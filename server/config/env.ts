import dotenv from 'dotenv';

dotenv.config();

export interface GeminiServerConfig {
  apiKey: string;
  defaultModel: string;
}

export interface IrysServerConfig {
  network: string | null;
  rpcUrl: string | null;
  token: string | null;
  privateKeyPresent: boolean;
}

export interface RuntimeServerConfig {
  port: number;
  appUrl: string | null;
  nodeEnv: string;
}

export function getRuntimeConfig(): RuntimeServerConfig {
  const parsedPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000,
    appUrl: process.env.APP_URL?.trim() || null,
    nodeEnv: process.env.NODE_ENV || 'development',
  };
}

export function getGeminiConfig(): GeminiServerConfig {
  return {
    apiKey: process.env.GEMINI_API_KEY?.trim() || '',
    defaultModel: 'gemini-4-hydrogen',
  };
}

/**
 * Strictly isolated from Gemini configuration.
 * Secrets (such as IRYS_PRIVATE_KEY) never leave the server process.
 */
export function getIrysConfig(): IrysServerConfig {
  return {
    network: process.env.IRYS_NETWORK?.trim() || null,
    rpcUrl: process.env.IRYS_RPC_URL?.trim() || null,
    token: process.env.IRYS_TOKEN?.trim() || null,
    privateKeyPresent: Boolean(process.env.IRYS_PRIVATE_KEY?.trim()),
  };
}
