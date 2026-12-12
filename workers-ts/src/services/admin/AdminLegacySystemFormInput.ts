import { ValidateException } from '@/utils/errors';
import { parseLevelActivationJson } from './AdminLevelActivationInput';

type Row = Record<string, unknown>;
const componentKeys = ['id', 'timestamp', 'name', 'titleConfig', 'titleShow', 'tipConfig', 'defaultValConfig',
  'wordsConfig', 'valConfig', 'numConfig', 'value'];

function row(input: unknown, keys: string[]): Row {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !keys.includes(key))) throw new ValidateException('系统表单字段无效');
  return input as Row;
}

function text(value: unknown) {
  if (typeof value !== 'string' || /[\p{Cc}\ud800-\udfff]/u.test(value)) throw new ValidateException('系统表单文字无效');
}

function component(value: unknown) {
  const item = row(value, componentKeys);
  for (const config of ['titleConfig', 'tipConfig', 'defaultValConfig'])
    if (item[config] !== undefined) text(row(item[config], ['value']).value);
  if (typeof item.id === 'number' && !Number.isSafeInteger(item.id)) throw new ValidateException('表单项 ID 无效');
  if (item.id !== undefined && typeof item.id !== 'number') text(item.id);
  if (item.timestamp !== undefined && !Number.isSafeInteger(item.timestamp)) throw new ValidateException('表单时间戳无效');
  if (item.titleShow !== undefined) row(item.titleShow, ['val']);
  for (const [name, field] of [['numConfig', 'val'], ['valConfig', 'tabVal']]) {
    if (item[name] === undefined) continue;
    const flag = row(item[name], [field])[field];
    if ((typeof flag !== 'number' && typeof flag !== 'string') || !/^[0-9]$/u.test(String(flag)))
      throw new ValidateException('表单组件设置无效');
  }
  if (item.wordsConfig !== undefined) {
    const choices = row(item.wordsConfig, ['list']).list;
    if (!Array.isArray(choices) || choices.length > 50) throw new ValidateException('系统表单选项无效');
    for (const option of choices) {
      if (typeof option === 'string') text(option);
      else {
        const choice = row(option, ['val', 'show']);
        text(choice.val);
        if (choice.show !== undefined && typeof choice.show !== 'boolean') throw new ValidateException('选项状态无效');
      }
    }
  }
  // Definition writes cannot supply respondent answers or claim attachment ownership.
  if (item.value !== undefined && item.value !== '' && !(Array.isArray(item.value) && !item.value.length))
    throw new ValidateException('表单定义不能包含提交内容');
}

export function systemFormInput(body: Row, rename = false) {
  row(body, rename ? ['name'] : ['name', 'value']);
  text(body.name);
  if (rename) return { name: body.name };
  let value = body.value;
  if (typeof value === 'string') {
    try { value = parseLevelActivationJson(value); }
    catch { throw new ValidateException('表单组件 JSON 无效或字段重复'); }
  }
  if (!value || typeof value !== 'object') throw new ValidateException('系统表单组件无效');
  if (!Array.isArray(value) && Object.keys(value).some(key => !/^[0-9]{1,16}$/u.test(key)))
    throw new ValidateException('系统表单组件索引无效');
  const components = Object.values(value);
  if (!components.length || components.length > 100) throw new ValidateException('表单组件数量无效');
  components.forEach(component);
  return { name: body.name, value };
}
