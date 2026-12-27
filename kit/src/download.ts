/** Saves a blob as a file: a temporary link to an object URL is clicked, then removed; the URL is revoked a second later. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Some browsers drop the download when the URL is revoked in the turn of the click
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
