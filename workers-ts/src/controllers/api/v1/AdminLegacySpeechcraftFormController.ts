import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { speechcraftForm, type SpeechcraftFormTarget } from '@/services/admin/AdminLegacySpeechcraftForm';
import { jsonOk } from '@/utils/json';

function form(target: SpeechcraftFormTarget) {
  return async (c: Context<AppHonoEnv>) => {
    const actor = {
      id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    };
    return jsonOk(c, await speechcraftForm(c.get('container'), actor, target,
      new URL(c.req.url).searchParams, c.req.param('id')));
  };
}

export const speechCreate = form('speech-create');
export const categoryCreate = form('category-create');
export const categoryEdit = form('category-edit');
