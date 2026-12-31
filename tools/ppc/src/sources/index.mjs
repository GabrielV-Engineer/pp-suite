// The monitoring tools that `ppc incidents` reads by code. Each one says, in its own file:
//   name     how it is called in what a person reads
//   reads    whether this is what it prints: (data, command) => boolean
//   signals  its list and what it cannot see: (data, { command, now }) => { list, blind }
//   warns    what the options of the command hide, and the data does not tell: (command, data) => [text]     (optional)
//   empty    what no output at all means, when the tool ends well with it: (command) => { list, blind } | null (optional)
//   detail   what the list leaves out and the same tool gives one by one (details.mjs)                         (optional)
// tools/ppc/test/sources.test.mjs holds what every one of them owes.
import azure from './azure.mjs';
import cloudflare from './cloudflare.mjs';
import cloudwatch from './cloudwatch.mjs';
import datadog from './datadog.mjs';
import elastic from './elastic.mjs';
import gcloud from './gcloud.mjs';
import grafana from './grafana.mjs';
import oracle from './oracle.mjs';
import pagerduty from './pagerduty.mjs';
import prometheus from './prometheus.mjs';
import sentry from './sentry.mjs';
import vercel from './vercel.mjs';

export const SOURCES = [sentry, grafana, datadog, prometheus, pagerduty, cloudwatch, elastic, gcloud, oracle, azure, cloudflare, vercel];
