const UPLOAD_ENDPOINT = 'https://img.geekhirusha.com/upload.php';

/**
 * Validates that a stored photo string is actually a renderable image URL
 * (prevents raw JSON error responses from rendering broken <img> icons).
 */
export function isValidImageUrl(url: string | null | undefined): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  );
}

function compressImageToCanvas(
  fileOrBlob: Blob,
  maxDim: number,
  quality: number
): Promise<{ blob: Blob; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(fileOrBlob);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else if (height > maxDim) {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }

        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image canvas'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Failed to compress image'));
              return;
            }
            resolve({ blob, dataUrl });
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error('Failed to decode image file'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
  });
}

/**
 * Compresses and uploads a bill/receipt image to img.geekhirusha.com using the required `image` field.
 * Strictly validates that the returned URL is a real image URL, and falls back to a compact
 * embedded JPEG data URL if the external image host is temporarily unavailable so bill photos never break.
 */
export async function compressAndUploadBillImage(
  fileOrBlob: Blob,
  filename = 'bill_photo.jpg'
): Promise<string> {
  const { blob } = await compressImageToCanvas(fileOrBlob, 1200, 0.78);

  try {
    const formData = new FormData();
    // upload.php expects field name "image" (not "file")
    formData.append('image', blob, filename);

    const res = await fetch(UPLOAD_ENDPOINT, {
      method: 'POST',
      body: formData,
    });

    if (res.ok) {
      const text = await res.text();
      try {
        const json = JSON.parse(text);
        const candidateUrl = json.url || json.display_url || json.fileUrl || json.data?.url;
        if (json.success !== false && isValidImageUrl(candidateUrl)) {
          return candidateUrl;
        }
      } catch {
        const trimmed = text.trim();
        if (isValidImageUrl(trimmed)) {
          return trimmed;
        }
      }
    }
  } catch (err) {
    console.warn('External image upload failed, falling back to compressed inline image:', err);
  }

  // Reliable compact fallback if external upload host fails or rejects
  const fallback = await compressImageToCanvas(fileOrBlob, 800, 0.62);
  return fallback.dataUrl;
}
