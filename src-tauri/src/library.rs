use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
};
use walkdir::WalkDir;

#[derive(Serialize)]
struct Dependency {
    unique_id: String,
    is_required: bool,
    minimum_version: Option<String>,
}
#[derive(Serialize)]
struct SubMod {
    name: String,
    unique_id: String,
    version: String,
    author: String,
    description: String,
    relative_path: String,
    dependencies: Vec<Dependency>,
}
#[derive(Serialize)]
pub struct Pack {
    id: String,
    folder_name: String,
    name: String,
    version: String,
    author: String,
    description: String,
    unique_ids: Vec<String>,
    sub_mods: Vec<SubMod>,
}

fn field<'a>(obj: &'a Value, key: &str) -> &'a Value {
    obj.as_object()
        .and_then(|o| o.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)))
        .map(|(_, v)| v)
        .unwrap_or(&Value::Null)
}
fn string(obj: &Value, key: &str) -> String {
    field(obj, key)
        .as_str()
        .unwrap_or_default()
        .trim()
        .to_owned()
}
fn manifest(path: &Path, root: &Path) -> Option<SubMod> {
    let raw = fs::read_to_string(path).ok()?;
    let m: Value = json5::from_str(raw.trim_start_matches('\u{feff}')).ok()?;
    m.as_object()?;
    let parent = path.parent()?;
    let mut name = string(&m, "Name");
    if name.is_empty() {
        name = parent.file_name()?.to_string_lossy().into_owned()
    }
    let mut unique_id = string(&m, "UniqueID");
    if unique_id.is_empty() {
        unique_id = name.split_whitespace().collect::<Vec<_>>().join(".")
    }
    let mut dependencies: Vec<Dependency> = vec![];
    let content = field(&m, "ContentPackFor");
    for (d, is_content) in field(&m, "Dependencies")
        .as_array()
        .into_iter()
        .flatten()
        .map(|d| (d, false))
        .chain([(content, true)])
    {
        let id = string(d, "UniqueID");

        if id.is_empty()
            || (is_content
                && dependencies
                    .iter()
                    .any(|dep| dep.unique_id.eq_ignore_ascii_case(&id)))
        {
            continue;
        }
        dependencies.push(Dependency {
            unique_id: id,
            is_required: is_content || field(d, "IsRequired").as_bool().unwrap_or(true),
            minimum_version: field(d, "MinimumVersion").as_str().map(str::to_owned),
        });
    }
    let v = field(&m, "Version");
    let mut version = string(&m, "Version");
    if v.is_object() {
        version = ["MajorVersion", "MinorVersion", "PatchVersion"]
            .map(|key| field(v, key).as_u64().unwrap_or(0).to_string())
            .join(".");
        let build = field(v, "Build");
        if !build.is_null() && build != 0 && build != "" {
            version.push_str(&format!("-{}", build.to_string().trim_matches('"')))
        }
    }
    Some(SubMod {
        name,
        unique_id,
        version,
        author: string(&m, "Author"),
        description: string(&m, "Description"),
        relative_path: if parent == root {
            ".".into()
        } else {
            parent
                .strip_prefix(root)
                .ok()?
                .to_string_lossy()
                .into_owned()
        },
        dependencies,
    })
}

fn visible(entry: &walkdir::DirEntry) -> bool {
    let name = entry.file_name().to_string_lossy();
    !name.starts_with('.') && name != "__MACOSX"
}
pub fn scan(dir: &Path) -> Vec<Pack> {
    let mut packs = vec![];
    for entry in WalkDir::new(dir)
        .min_depth(1)
        .max_depth(1)
        .sort_by_file_name()
        .into_iter()
        .flatten()
        .filter(|e| visible(e) && e.file_type().is_dir())
    {
        let id = entry.file_name().to_string_lossy().into_owned();
        let sub_mods: Vec<_> = WalkDir::new(entry.path())
            .sort_by_file_name()
            .into_iter()
            .filter_entry(visible)
            .flatten()
            .filter(|e| {
                e.file_type().is_file() && e.file_name().eq_ignore_ascii_case("manifest.json")
            })
            .filter_map(|e| manifest(e.path(), entry.path()))
            .collect();
        let Some(primary) = sub_mods.iter().min_by_key(|m| {
            (
                if m.relative_path == "." {
                    0
                } else {
                    m.relative_path.len()
                },
                m.name.to_lowercase(),
            )
        }) else {
            continue;
        };
        let mut seen = HashSet::new();
        let unique_ids = sub_mods
            .iter()
            .map(|m| m.unique_id.clone())
            .filter(|uid| seen.insert(uid.clone()))
            .collect();
        packs.push(Pack {
            folder_name: id.clone(),
            name: if sub_mods.len() == 1 {
                primary.name.clone()
            } else {
                id.clone()
            },
            id,
            version: primary.version.clone(),
            author: primary.author.clone(),
            description: primary.description.clone(),
            unique_ids,
            sub_mods,
        });
    }
    packs.sort_by_key(|p| p.name.to_lowercase());
    packs
}

pub fn missing(packs: &[Pack], enabled: &[String], builtins: bool) -> Vec<Value> {
    let mut provided = HashSet::new();
    if builtins {
        provided.extend([
            "smapi.consolecommands".to_owned(),
            "smapi.savebackup".to_owned(),
        ]);
    }
    let mut available = HashMap::new();
    for p in packs {
        for uid in &p.unique_ids {
            available.entry(uid.to_lowercase()).or_insert(p);
            if enabled.contains(&p.id) {
                provided.insert(uid.to_lowercase());
            }
        }
    }
    let mut result = vec![];
    for p in enabled
        .iter()
        .filter_map(|id| packs.iter().find(|p| p.id == *id))
    {
        let mut seen = HashSet::new();
        for d in p.sub_mods.iter().flat_map(|m| &m.dependencies) {
            let key = d.unique_id.to_lowercase();
            if !d.is_required || provided.contains(&key) || !seen.insert(key.clone()) {
                continue;
            }
            let found = available.get(&key);
            result.push(
                json!({"mod_id":p.id,"mod_name":p.name,"required_unique_id":d.unique_id,
                "available_mod_id":found.map(|m|&m.id),"available_mod_name":found.map(|m|&m.name)}),
            );
        }
    }
    result
}
