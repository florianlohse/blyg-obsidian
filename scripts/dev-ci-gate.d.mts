export const REQUIRED_CI_JOBS: string[];
export function requiredJobsGreen(jobs: { name: string; conclusion: string | null }[], required?: string[]): { ok: boolean; problems: string[] };
