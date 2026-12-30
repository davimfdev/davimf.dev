import { handleApi } from './lib/integrations/gateway';

/** API externa em /api/v1. Os caminhos vêm da tabela em lib/integrations/routes.ts. */
export default (req: Request): Promise<Response> => handleApi(req);
