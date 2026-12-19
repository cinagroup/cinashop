import { loginCaptchaHandlers } from '@/controllers/api/v1/AdminLoginCaptchaController';
import { supplierPuzzle } from '@/services/auth/LoginPuzzle';

export const { enabled, challenge, verify } = loginCaptchaHandlers(supplierPuzzle);
