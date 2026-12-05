import { describe, it, expect } from 'vitest';
import { channelTypeText, channelStatusText, channelStatusType, channelVerificationText } from '../src/pages/operations/enterpriseWechatPresentation';
describe('PHP channel display contract', () => {
  it('distinguishes specified members from schedule cycles', () => {
    expect(channelTypeText(0)).toBe('全天在线');
    expect(channelTypeText(1)).toBe('自动上线');
    expect(channelTypeText(3)).toBe('—');
  });
  it('shows enabled status as open/success and disabled as closed/info', () => {
    expect([channelStatusText(1), channelStatusType(1)]).toEqual(['开启', 'success']);
    expect([channelStatusText(0), channelStatusType(0)]).toEqual(['关闭', 'info']);
    expect([channelStatusText(2), channelStatusType(2)]).toEqual(['状态 2', 'info']);
    expect(channelStatusText(null)).toBe('—');
  });
  it('does not infer a verification choice from string truthiness or unknown history', () => {
    expect(channelVerificationText('0')).toBe('关闭');
    expect(channelVerificationText('1')).toBe('开启');
    for (const value of [null, undefined, 2, '', 'false']) expect(channelVerificationText(value)).toBe('—');
  });
});
