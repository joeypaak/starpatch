use crate::{
    library::{self, Pack},
    platform,
    state::Registry,
};
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};
use walkdir::WalkDir;

#[derive(Default, Serialize)]
pub struct Report {
    imported: Vec<Pack>,
    replaced: Vec<Pack>,
    conflicts: Vec<Value>,
    errors: Vec<String>,
}

fn copy_tree(source: &Path, dest: &Path) -> Result<()> {
    for entry in WalkDir::new(source).min_depth(1) {
        let entry = entry?;
        let target = dest.join(entry.path().strip_prefix(source)?);
        if entry.file_type().is_dir() {
            fs::create_dir(target)?;
        } else {
            ensure!(
                entry.file_type().is_file(),
                "Unsupported link or special file: {}",
                entry.path().display()
            );
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}
fn unwrap(mut root: PathBuf) -> Result<PathBuf> {
    loop {
        let mut entries = fs::read_dir(&root)?.collect::<std::io::Result<Vec<_>>>()?;
        entries.retain(|e| {
            !e.file_name().to_string_lossy().starts_with('.') && e.file_name() != "__MACOSX"
        });
        if entries.len() != 1 || !entries[0].file_type()?.is_dir() {
            return Ok(root);
        }
        root = entries[0].path();
    }
}
fn import_one(library: &Path, source: &Path, replace: bool, out: &mut Report) -> Result<()> {
    let source = source.canonicalize()?;
    ensure!(
        !library.canonicalize()?.starts_with(&source),
        "Cannot import a parent of the library"
    );
    let tmp = tempfile::tempdir_in(library)?;
    let root = tmp.path().join("pack");
    fs::create_dir(&root)?;
    let filename = source
        .file_name()
        .context("Missing source name")?
        .to_string_lossy();
    let base = if source.is_dir() {
        copy_tree(&source, &root)?;
        filename.as_ref()
    } else {
        ensure!(source.is_file(), "Expected an archive or folder");
        let ext = [".zip", ".tar.gz", ".tgz", ".7z", ".rar"]
            .into_iter()
            .find(|ext| filename.to_ascii_lowercase().ends_with(ext))
            .context("Unsupported archive type")?;
        platform::extract(&source, &root)?;
        &filename[..filename.len() - ext.len()]
    };
    let candidate = unwrap(root.clone())?;
    let incoming = library::inspect(&candidate).context("No valid SMAPI manifest.json found")?;
    let mut existing = None;
    for pack in library::scan(library) {
        let overlap: Vec<_> = incoming
            .unique_ids
            .iter()
            .filter(|id| {
                pack.unique_ids
                    .iter()
                    .any(|uid| uid.eq_ignore_ascii_case(id))
            })
            .collect();
        if overlap.is_empty() {
            continue;
        }
        ensure!(
            existing.is_none(),
            "Multiple installed packs overlap. Resolve the conflicts individually."
        );
        existing = Some(
            json!({"source_path":source,"incoming_name":incoming.name,"existing_mod_id":pack.id,
            "existing_name":pack.name,"conflicting_unique_ids":overlap}),
        );
    }
    // Keep the folder ID on replacement so all profiles retain their membership.
    let backup = tmp.path().join("previous");
    let dest = if let Some(conflict) = existing {
        if !replace {
            out.conflicts.push(conflict);
            return Ok(());
        }
        let target = library.join(conflict["existing_mod_id"].as_str().unwrap());
        ensure!(
            target.canonicalize()? != source,
            "Cannot replace a pack with itself"
        );
        fs::rename(&target, &backup)?;
        target
    } else {
        let name = if root == candidate {
            base
        } else {
            &incoming.id
        }
        .trim();
        ensure!(
            !name.is_empty() && !name.starts_with('.') && name != "__MACOSX",
            "Invalid pack folder name"
        );
        let mut dest = library.join(name);
        let mut n = 2;
        while fs::symlink_metadata(&dest).is_ok() {
            dest = library.join(format!("{name} ({n})"));
            n += 1;
        }
        dest
    };
    let installed = fs::rename(&candidate, &dest)
        .map_err(anyhow::Error::from)
        .and_then(|_| library::inspect(&dest).context("Cannot read installed mod"));
    match installed {
        Ok(pack) if backup.exists() => out.replaced.push(pack),
        Ok(pack) => out.imported.push(pack),
        Err(e) => {
            if backup.exists() {
                let retained = tmp.keep();
                if dest.exists() {
                    fs::rename(&dest, retained.join("failed"))?;
                }
                fs::rename(&backup, &dest)
                    .with_context(|| format!("Backup retained at {}", backup.display()))?;
                fs::remove_dir_all(retained)?;
            }
            return Err(e);
        }
    }
    Ok(())
}

pub fn import(dir: &Path, paths: Vec<PathBuf>, replace: bool) -> Result<Report> {
    let library = dir.join("library");
    fs::create_dir_all(&library)?;
    ensure!(!library.is_symlink(), "Library cannot be a symbolic link");
    let mut out = Report::default();
    for source in paths {
        if let Err(e) = import_one(&library, &source, replace, &mut out) {
            out.errors.push(format!("{}: {e:#}", source.display()))
        }
    }
    Ok(out)
}
pub fn remove(dir: &Path, id: &str) -> Result<()> {
    let library = dir.join("library");
    ensure!(
        !library.is_symlink() && library::scan(&library).iter().any(|p| p.id == id),
        "Unknown mod"
    );
    let mut registry = Registry::load(dir)?;
    for profile in &mut registry.profiles {
        profile.enabled_mod_ids.retain(|m| m != id)
    }
    let trash = tempfile::tempdir_in(&library)?;
    let target = library.join(id);
    let old = trash.path().join("removed");
    fs::rename(&target, &old)?;
    if let Err(e) = registry.save(dir) {
        let retained = trash.keep();
        fs::rename(old, target)?;
        fs::remove_dir(retained)?;
        return Err(e);
    }
    Ok(())
}
