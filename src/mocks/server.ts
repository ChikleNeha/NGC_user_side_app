import { setupServer } from 'msw/node';
import { handlers } from './handlers';

/** Node-side MSW server used only by Vitest integration tests. */
export const server = setupServer(...handlers);
