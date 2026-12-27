import { gateway } from 'ai';
import type { NamedModel } from '@/lib/researcher/agent';

export const gatewayModel = (id: string): NamedModel => ({ id, model: gateway(id) });
