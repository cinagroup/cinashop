export interface MemberBalance {
  now_money: string;
  recharge: number;
  orderStatusSum: number;
}

export interface MemberMoneyRow {
  id: number;
  title: string;
  mark: string;
  number: string;
  pm: number;
  add_time: string;
}

// Both legacy history routes use 1 for expenses and 2 for income.
export type MoneyDirection = 0 | 1 | 2;
export interface MemberMoneyPage { list: MemberMoneyRow[]; count: number }

export function memberBalanceState() {
  return {
    summary: null as MemberBalance | null, summaryError: '', direction: 0 as MoneyDirection,
    rows: [] as MemberMoneyRow[], page: 0, more: true, loading: false, historyError: '',
  };
}

export function memberBalanceReader(state: ReturnType<typeof memberBalanceState>, reads: {
  summary(): Promise<MemberBalance>;
  history(direction: MoneyDirection, page: number): Promise<MemberMoneyPage>;
}) {
  let session = 0;
  let selection = 0;

  function clear() {
    session++;
    selection++;
    Object.assign(state, memberBalanceState());
  }

  async function summary() {
    const current = session;
    try {
      const data = await reads.summary();
      if (typeof data?.now_money !== 'string' || !Number.isFinite(data.recharge) || !Number.isFinite(data.orderStatusSum)) {
        throw Error('余额统计格式无效');
      }
      if (current === session) { state.summary = data; state.summaryError = ''; }
    } catch {
      if (current === session) state.summaryError = '余额统计加载失败';
    }
  }

  async function next() {
    if (state.loading || !state.more) return;
    const current = selection;
    const page = state.page + 1;
    state.loading = true;
    state.historyError = '';
    try {
      const result = await reads.history(state.direction, page);
      if (current !== selection) return;
      const existing = new Set(state.rows.map(row => row.id));
      state.rows.push(...result.list.filter(row => !existing.has(row.id)));
      state.page = page;
      state.more = result.list.length > 0 && state.rows.length < result.count;
    } catch {
      if (current === selection) state.historyError = '余额明细加载失败';
    } finally {
      if (current === selection) state.loading = false;
    }
  }

  function select(direction: MoneyDirection) {
    selection++;
    Object.assign(state, { direction, rows: [], page: 0, more: true, loading: false });
    return next();
  }

  function refresh() {
    const direction = state.direction;
    clear();
    return Promise.all([summary(), select(direction)]);
  }

  return { clear, refresh, select, next, summary };
}
