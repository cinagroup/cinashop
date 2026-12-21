import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type TaskValues = { id: number; level_id: number; task_type: string; number: number; sort: number;
  is_show: number; is_must: number; illustrate: string };
export type Task = TaskValues & { name: string; active: number; archived: number };
type Review = { version: string; level_id: number; level_name: string; frozen: boolean; requirement: 'none'|'any'|'all' };
export type TaskList = Review & { count: number; list: Task[] };
export type TaskForm = Review & { choices: { type: string; label: string; max: number; template: string }[]; values: TaskValues };
type Result = { committed: true; id: number; level_id: number };

export function levelTasks(level: number, signal: AbortSignal) {
  const token = getToken();
  function check() {
    if (!token || signal.aborted || token !== getToken()) throw Error('登录已变化');
  }
  function options(action?: string, version?: string, body?: unknown) {
    check();
    const headers = { 'Cache-Control': 'no-store', ...(action && { 'If-Match': `"${version}"`,
      'X-Admin-Confirmed': 'level-task-' + action }), ...(body !== undefined && { 'Content-Type': 'application/json' }) };
    return { signal, headers, transformRequest: [(_: unknown, sent: Record<string,unknown>) => {
      check();
      if (sent['Authori-zation'] !== 'Bearer ' + token) throw Error('登录已变化');
      return JSON.stringify(body);
    }] };
  }
  async function checked(promise: Promise<Result>, id: number) {
    const result = await promise;
    check();
    if (result?.committed !== true || result.level_id !== level || !Number.isInteger(result.id) ||
        result.id < 1 || (id && result.id !== id)) throw Error('任务回执无效');
    return result;
  }
  function review<T extends Review>(data: T) {
    check();
    if (data?.level_id !== level || !/^[a-f0-9]{64}$/u.test(data.version)) throw Error('任务版本无效');
    return data;
  }
  return {
    async list(params: { page: number; limit: number; name: string; is_show: string }) {
      return review(await getData<TaskList>(request.get(`/user/user_level/task/${level}`, { ...options(), params })));
    },
    async form(id: number) {
      const data = review(await getData<TaskForm>(request.get('/user/user_level/create_task', { ...options(), params: { level_id: level, id } })));
      if (data.values?.id !== id || data.values.level_id !== level) throw Error('任务归属不符');
      return data;
    },
    save(form: TaskForm) {
      const { id, level_id, task_type, number, sort, is_show, is_must, illustrate } = form.values;
      if (level_id !== level) throw Error('任务归属不符');
      const body = { id, level_id, task_type, number, sort, is_show, is_must, illustrate };
      return checked(getData<Result>(request.post('/user/user_level/save_task', undefined, options('save',form.version,body))),id);
    },
    sort(id: number, value: number, version: string) {
      return checked(getData<Result>(request.put(`/user/user_level/set_task/${id}`, undefined, options('field',version,{field:'sort',value}))),id);
    },
    show(id: number, flag: number, version: string) {
      return checked(getData<Result>(request.put(`/user/user_level/set_task_show/${id}/${flag}`, undefined, options('show',version))),id);
    },
    must(id: number, flag: number, version: string) {
      return checked(getData<Result>(request.put(`/user/user_level/set_task_must/${id}/${flag}`, undefined, options('must',version))),id);
    },
    remove(id: number, version: string) {
      return checked(getData<Result>(request.delete(`/user/user_level/delete_task/${id}`, options('remove',version))),id);
    },
  };
}
