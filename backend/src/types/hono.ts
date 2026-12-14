import type { AuthActor } from '../domain/types.js';
import type { ServiceContext } from '../services/skill.service.js';

export interface AppVariables {
  ctx: ServiceContext;
  actor: AuthActor | null;
  clientIp: string | null;
}

export interface HonoAppEnv {
  Variables: AppVariables;
}
