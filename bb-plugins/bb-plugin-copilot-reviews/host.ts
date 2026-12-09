import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { experimental_defineHostEntry } from '@get-bb/plugin-sdk/host';
import { hostContract, reviewSchema, type Review } from './contract';

// bb stops a host call after 30 seconds, so `gh` must fail before that time.
const GH_TIMEOUT_MS = 25_000;

function gh(args: string[], signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'gh',
      args,
      {
        cwd: homedir(),
        signal,
        timeout: GH_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
          return;
        }
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          reject(new Error('The GitHub CLI (`gh`) is not on the PATH of this machine. Install it, then run `gh auth login`.'));
          return;
        }
        const detail = stderr.trim() || error.message;
        reject(new Error(`\`gh ${args[0]} ${args[1]}\` failed: ${detail}`));
      },
    );
  });
}

function parseReviews(lines: string): Review[] {
  return lines
    .split('\n')
    .filter(line => line.trim() !== '')
    .map(line => reviewSchema.parse(JSON.parse(line)));
}

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    requestReview: async ({ host, repository, number }, context) => {
      // `--add-reviewer` also asks again when Copilot reviewed the pull request before.
      await gh(['pr', 'edit', `https://${host}/${repository}/pull/${number}`, '--add-reviewer', '@copilot'], context.signal);
      return {};
    },
    listReviews: async ({ host, repository, number }, context) => {
      const stdout = await gh(
        [
          'api',
          '--hostname',
          host,
          '--paginate',
          `repos/${repository}/pulls/${number}/reviews`,
          '--jq',
          // `tojson` gives one object on each line, whatever the terminal state is.
          '.[] | {id, login: (.user.login // ""), url: .html_url} | tojson',
        ],
        context.signal,
      );
      return { reviews: parseReviews(stdout) };
    },
  },
});
