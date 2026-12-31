// Claude Code's own question before a command that destroys what cannot be brought back, for the tools the project uses. They are `ask` rules
// of its settings (code.claude.com/docs/en/permissions), which ask in every mode. They help and are not a barrier: a script that runs the
// same command is not seen.

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { git } from './gitmeasure.mjs';

const RULES = {
  terraform: ['terraform destroy', 'terraform apply -destroy', 'terraform state rm', 'tofu destroy', 'tofu apply -destroy', 'tofu state rm'],
  docker: ['docker volume rm', 'docker volume prune', 'docker system prune', 'docker compose down -v', 'docker compose down --volumes'],
  kubernetes: ['kubectl delete', 'kubectl drain', 'helm uninstall', 'helm delete'],
  aws: ['aws * delete-*', 'aws * terminate-*', 'aws s3 rm', 'aws s3 rb'],
  gcloud: ['gcloud * delete', 'gsutil rm', 'bq rm'],
  azure: ['az * delete'],
  oracle: ['oci * delete', 'oci * terminate'],
};
const PROVIDERS = { aws: /provider\s+"aws"/, gcloud: /provider\s+"google(-beta)?"/, azure: /provider\s+"azurerm"/, oracle: /provider\s+"oci"/ };
const ruleOf = (command) => `Bash(${command}${command.endsWith('*') ? '' : ' *'})`;

const reader = (root) => (f) => {
  try {
    return readFileSync(join(root, f), 'utf8');
  } catch {
    return '';
  }
};

/** The infrastructure git tracks in a folder, by kind: the Terraform files, those that build an image, the compose files and Kubernetes. */
export function infraFiles(root) {
  let files = [];
  try {
    files = git(root, ['ls-files', '-z']).split('\0').filter(Boolean);
  } catch {
    // not a repository: nothing is known, and nothing is offered
  }
  const read = reader(root);
  return {
    terraform: files.filter((f) => /\.(tf|tofu)$/.test(f)),
    images: files.filter((f) => /^(Dockerfile|Containerfile)(\..+)?$|\.dockerfile$/i.test(basename(f))),
    compose: files.filter((f) => /^(docker-)?compose(\..+)?\.ya?ml$/i.test(basename(f))),
    kubernetes: files.filter((f) => /^(Chart|kustomization)\.ya?ml$/.test(basename(f)) || (/\.ya?ml$/.test(f) && !/(^|\/)\.(github|sddpp|architect|specify)\//.test(f) && /^apiVersion:/m.test(read(f)) && /^kind:/m.test(read(f)))),
  };
}

/** The rules for each tool the project's files show, from what git tracks: { terraform: ['Bash(terraform destroy *)', ...], ... }. */
export function askRules(root) {
  const read = reader(root);
  const { terraform, images, compose, kubernetes } = infraFiles(root);
  const uses = new Set();
  if (terraform.length) uses.add('terraform');
  if (images.length || compose.length) uses.add('docker');
  if (kubernetes.length) uses.add('kubernetes');
  const infra = terraform.map(read).join('\n');
  const production = read('.sddpp/standards.yaml'); // the project's commands that deploy or list alerts name the tool of its cloud
  for (const [cloud, provider] of Object.entries(PROVIDERS)) {
    const program = { aws: 'aws', gcloud: 'gcloud', azure: 'az', oracle: 'oci' }[cloud];
    if (provider.test(infra) || new RegExp(`_command:.*\\b${program} `).test(production)) uses.add(cloud);
  }
  return Object.fromEntries(Object.entries(RULES).filter(([tool]) => uses.has(tool)).map(([tool, commands]) => [tool, commands.map(ruleOf)]));
}

/** The settings with those rules in `permissions.ask`. A tool that has one of them, wherever a person put it, was decided and stays as it is. */
export function withAskRules(text, rules) {
  const data = String(text ?? '').trim() ? JSON.parse(text) : {};
  const own = new Set(['allow', 'ask', 'deny'].flatMap((k) => data.permissions?.[k] ?? []));
  const missing = Object.values(rules).filter((list) => !list.some((r) => own.has(r))).flat();
  if (!missing.length) return text;
  return `${JSON.stringify({ ...data, permissions: { ...data.permissions, ask: [...(data.permissions?.ask ?? []), ...missing] } }, null, 2)}\n`;
}
