declare global { interface Window { catalogText?: (text: string) => string } }
const t = (text: string) => window.catalogText?.(text) ?? text;
// Enhance the standalone catalog without requiring Vue Router or a live API for browsing.
import { createPinia } from 'pinia';
import { apiCartCount } from '@/api/cart';
import { apiPcCompany } from '@/api/pcBase';
import { apiPcMessageSummary } from '@/api/pcMessages';
import { useAuthStore } from '@/stores/auth';
import { captureAuthSession, getUid, isCurrentAuthSession, onAuthChange } from '@/utils/auth';

const header = document.querySelector<HTMLElement>('.shop-header')!;
const login = header.querySelector<HTMLElement>('#login')!;
const logout = header.querySelector<HTMLButtonElement>('#logout')!;
const account = header.querySelector<HTMLElement>('#account')!;
const messages = header.querySelector<HTMLElement>('#messages')!;
const count = header.querySelector<HTMLElement>('#cartCount')!;
const auth = useAuthStore(createPinia());

let unread = '';
function updateMessages() {
  messages.textContent = t('站内信') + unread;
}

function refresh() {
  const session = captureAuthSession();
  const uid = getUid();
  login.hidden = !!session.token;
  account.hidden = logout.hidden = !session.token;
  messages.hidden = !session.token || !uid;
  count.hidden = true;
  unread = '';
  updateMessages();
  if (!session.token) return;
  void apiCartCount().then(result => {
    if (!isCurrentAuthSession(session) || result.count <= 0) return;
    count.textContent = String(result.count);
    count.hidden = false;
  }).catch(() => {});
  if (uid) void apiPcMessageSummary(uid).then(result => {
    if (!isCurrentAuthSession(session) || !result.unread) return;
    unread = ' ' + (result.unread > 99 ? '99+' : result.unread);
    updateMessages();
  }).catch(() => {});
}

logout.onclick = async () => {
  logout.disabled = true;
  try {
    const result = await auth.logout();
    if (result.clearedCurrentSession && !result.serverRevoked) window.alert(t('本机已退出，服务器会话撤销未确认。'));
  } finally { logout.disabled = false; }
};
onAuthChange(refresh);
window.addEventListener('catalog-language', updateMessages);
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
refresh();

void apiPcCompany().then(company => {
  if (company.siteName) header.querySelector<HTMLElement>('.welcome')!.textContent = company.siteName;
  if (company.logo) header.querySelector<HTMLImageElement>('.logo-img')!.src = company.logo;
}).catch(() => {});
