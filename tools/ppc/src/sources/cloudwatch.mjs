// CloudWatch: `aws cloudwatch describe-alarms --alarm-types MetricAlarm CompositeAlarm LogAlarm --output json`.
import { bad, day, isObject, oneLine, signal } from './common.mjs';

const KINDS = ['MetricAlarms', 'CompositeAlarms', 'LogAlarms'];
/** An alarm whose only work is to add or take away machines is in ALARM as part of its normal life. */
const onlyScales = (a) => Array.isArray(a.AlarmActions) && a.AlarmActions.length > 0 && a.AlarmActions.every((x) => /^arn:[\w-]+:autoscaling:/.test(x));

export default {
  name: 'CloudWatch',
  reads: (data) => isObject(data) && KINDS.some((k) => Array.isArray(data[k])),
  signals(data, { now }) {
    const blind = [];
    const list = [];
    const alarms = KINDS.flatMap((k) => data[k] ?? []);
    for (const a of alarms) {
      const name = oneLine(a?.AlarmName);
      if (!name || !a.StateValue) bad('an alarm of CloudWatch has no name or no state');
      if (onlyScales(a)) continue;
      const say = (why) => blind.push(`the alarm "${name}" of CloudWatch ${why}: whether what it watches is right is not known`);
      if (a.StateValue === 'INSUFFICIENT_DATA') say('has no data');
      else if (['EVALUATION_ERROR', 'EVALUATION_FAILURE'].includes(a.EvaluationState)) say('could not be evaluated');
      else if (a.EvaluationState === 'PARTIAL_DATA') say('was evaluated with part of the data');
      if (a.StateValue !== 'ALARM') continue;
      // the region and the name, never the number of the account
      const region = /^arn:[\w-]+:cloudwatch:([\w-]+):/.exec(a.AlarmArn ?? '')?.[1];
      list.push(signal({ ref: oneLine(`cloudwatch:${region ? `${region}/` : ''}${name}`, 300), kind: 'alert', source: 'CloudWatch', source_state: 'firing', title: name, first_seen: day(a.StateTransitionedTimestamp ?? a.StateUpdatedTimestamp), last_seen: new Date(now).toISOString() }));
    }
    if (!alarms.length) blind.push('CloudWatch has no alarm in that account and region, so nobody is watching');
    if (data.NextToken) blind.unshift('CloudWatch has more alarms than it gave: take --max-items out of the command');
    return { list, blind };
  },
  warns(command) {
    if (!/\bcloudwatch describe-alarms\b/.test(command)) return [];
    return [
      ...(/CompositeAlarm/.test(command) && /LogAlarm/.test(command) ? [] : ['the command leaves out the composite or the log alarms of CloudWatch, which gives only metric ones by itself: add --alarm-types MetricAlarm CompositeAlarm LogAlarm']),
      ...(/--state-value\b/.test(command) ? ['the command asks CloudWatch for one state only, so an alarm with no data does not show: take --state-value out of it'] : []),
      ...(/--no-paginate\b/.test(command) ? ['the command asks CloudWatch for the first page only: take --no-paginate out of it'] : []),
    ];
  },
};
