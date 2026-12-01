/** PHP ChannelCode/WorkChannelCodeServices contracts; display only. */
export function channelTypeText(value: unknown): string {
  if (value === 0 || value === '0') return '全天在线';
  if (value === 1 || value === '1') return '自动上线';
  return '—';
}
export function channelStatusText(value: unknown): string {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) return '—';
  if (value === 0 || value === '0') return '关闭';
  if (value === 1 || value === '1') return '开启';
  return `状态 ${String(value)}`;
}
export function channelStatusType(value: unknown): 'success' | 'info' {
  if (value === 1 || value === '1') return 'success';
  if (value === 0 || value === '0') return 'info';
  return 'info';
}
export function channelVerificationText(value: unknown): string {
  if (value === 0 || value === '0') return '关闭';
  if (value === 1 || value === '1') return '开启';
  return '—';
}
