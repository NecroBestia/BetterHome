export interface ParsedInstallArgs {
  vault: string | null;
  version: string | null;
  fromRelease: boolean;
  help: boolean;
}

export const REPO: string;
export const ARTIFACTS: string[];
export const USAGE: string;

export function parseArgs(argv: readonly string[]): ParsedInstallArgs;
export function expandHome(raw: string, home?: string): string;
export function resolveVault(
  argv?: readonly string[],
  env?: Record<string, string | undefined>,
  cwd?: string,
  home?: string,
): { vault: string; args: ParsedInstallArgs };
export function installPlugin(options?: {
  argv?: readonly string[];
  env?: Record<string, string | undefined>;
  cwd?: string;
  home?: string;
  roots?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<{
  dest: string;
  id: string;
  version: string;
  source: "local" | "release";
}>;
