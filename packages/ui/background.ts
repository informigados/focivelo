import { useEffect, useState } from 'react';

const key = 'background';
const formats = ['image/jpeg', 'image/png', 'image/webp'];
type StoredBackground = { bytes: ArrayBuffer; type: string };

async function backgroundTransaction(file?: Blob | null): Promise<Blob | null> {
  const image = file ? { bytes: await file.arrayBuffer(), type: file.type } : null;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('focivelo-appearance', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('assets', file === undefined ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('assets');
      const request = file === undefined ? store.get(key) : image ? store.put(image, key) : store.delete(key);
      transaction.oncomplete = () => {
        if (file !== undefined) {
          resolve(file);
          return;
        }
        const stored = request.result as StoredBackground | Blob | undefined;
        resolve(stored instanceof Blob ? stored : stored ? new Blob([stored.bytes], { type: stored.type }) : null);
      };
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function compress(file: File): Promise<Blob> {
  if (!formats.includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('format');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (...bytes: number[]) => bytes.every((byte, i) => byte === header[i]);
  const kind = starts(255, 216, 255) ? 'image/jpeg' : starts(137, 80, 78, 71, 13, 10, 26, 10) ? 'image/png'
    : starts(82, 73, 70, 70) && header.slice(8).every((byte, i) => byte === [87, 69, 66, 80][i]) && header.length === 12 ? 'image/webp'
    : '';
  if (file.type !== kind) throw new Error('format');
  const source = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode'));
      image.src = source;
    });
    const ratio = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const drawing = canvas.getContext('2d', { alpha: false });
    if (!drawing) throw new Error('canvas');
    drawing.fillStyle = '#E5F0EB';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('encode')), 'image/jpeg', 0.78);
    });
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function useBackground(enabled: boolean) {
  const [image, setImage] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void backgroundTransaction().then(file => { if (active) setImage(file); }).catch(() => {});
    return () => { active = false; };
  }, [enabled]);
  useEffect(() => {
    if (!image) {
      setUrl(null);
      return;
    }
    const source = URL.createObjectURL(image);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [image]);

  return {
    url,
    async save(file: File | null) {
      const stored = await backgroundTransaction(file ? await compress(file) : null);
      setImage(stored);
    },
  };
}

export type Background = ReturnType<typeof useBackground>;
