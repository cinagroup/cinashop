import type { AppVariables, Env } from '@/env';

/** Canonical environment shape shared by Hono routers, handlers and middleware. */
export type AppHonoEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
