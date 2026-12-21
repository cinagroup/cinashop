(() => {
  const ticket = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const input = document.querySelector('#file');
  const preview = document.querySelector('img');
  const button = document.querySelector('button');
  const status = document.querySelector('#status');
  const match = /^sc[a-f0-9]{30}\.[a-f0-9]{32}\.([1-9]\d{9})\.[a-f0-9]{64}$/.exec(ticket);
  const active = () => match && Date.now() < Number(match[1]) * 1000;
  const expired = '二维码无效或已过期，请重新扫码。';
  if (!active()) { status.textContent = expired; return; }
  input.disabled = false;
  status.textContent = '请在二维码有效期内上传，每次一张。';
  function clear() {
    if (!preview.hidden) URL.revokeObjectURL(preview.src);
    preview.hidden = true;
    preview.removeAttribute('src');
    button.disabled = true;
  }
  input.addEventListener('change', () => {
    clear();
    const file = input.files[0];
    if (!file) return;
    if (!active()) { status.textContent = expired; return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 10485760) {
      status.textContent = '请选择 10 MiB 以内的 JPG、PNG 或 WebP 图片。';
      return;
    }
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    button.disabled = false;
    status.textContent = '请检查图片后确认上传。';
  });
  button.addEventListener('click', async () => {
    if (!active()) { status.textContent = expired; return; }
    const file = input.files[0];
    if (!file || button.disabled) return;
    input.disabled = button.disabled = true;
    status.textContent = '正在上传…';
    try {
      const response = await fetch('/adminapi/file/scan/upload', {
        method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: { 'X-Scan-Ticket': ticket, 'Content-Type': file.type }, body: file,
      });
      const result = await response.json();
      status.textContent = response.ok && result.status === 200 && result.data?.uploaded === true
        ? '已保存到素材库，可以继续选择下一张。'
        : '上传未完成，请检查图片、剩余张数和二维码有效期。';
    } catch {
      status.textContent = '无法确认上传结果，请先在后台核对图片。';
    } finally {
      clear();
      input.value = '';
      input.disabled = !active();
    }
  });
})();
