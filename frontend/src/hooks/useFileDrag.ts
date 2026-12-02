import { useEffect, useState } from "react";

/** Track file drags without reading paths or duplicating the native drop import. */
export function useFileDrag(): boolean {
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");

    const reset = () => {
      depth = 0;
      setIsDraggingFiles(false);
    };
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setIsDraggingFiles(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Browsers only deliver a drop when dragover's default action is cancelled.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      depth = Math.max(depth, 1);
      setIsDraggingFiles(true);
    };
    const onDragLeave = () => {
      depth = Math.max(depth - 1, 0);
      if (depth === 0) setIsDraggingFiles(false);
    };
    const onDrop = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
      // Let this bubble to pywebview, which supplies the actual filesystem paths.
      reset();
    };

    document.addEventListener("dragenter", onDragEnter);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      document.removeEventListener("dragenter", onDragEnter);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("dragleave", onDragLeave);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
    };
  }, []);

  return isDraggingFiles;
}
