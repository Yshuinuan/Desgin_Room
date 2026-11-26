import { BrowserWindow } from 'electron';

// Chromium applies the same image orientation as the canvas <img>. createImageBitmap
// decodes the default animation frame before compositing it on an opaque surface.
export async function jpeg(bytes: Buffer, edge: number, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const window = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
  });
  const close = () => {
    if (!window.isDestroyed()) window.destroy();
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    await window.loadURL('about:blank');
    return await window.webContents.executeJavaScript(`(async()=>{
      const binary=Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}),c=>c.charCodeAt(0));
      const img=await createImageBitmap(new Blob([binary]));
      const scale=Math.min(1,${Math.min(2048, edge)}/Math.max(img.width,img.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.width*scale));
      canvas.height=Math.max(1,Math.round(img.height*scale));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,canvas.width,canvas.height);img.close();
      return canvas.toDataURL('image/jpeg',0.85);
    })()`);
  } catch {
    throw Error('图片转换失败');
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}
