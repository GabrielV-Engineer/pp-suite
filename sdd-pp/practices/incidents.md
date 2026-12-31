# Which errors in service matter

- **Urgent, today:** people cannot finish what they came for, money or data is wrong or lost, or one person sees what is another's.
- **Next slice:** a page fails for some people, and there is another way.
- **Can wait:** rare, with a way around it, or nobody would notice.

Count people, not lines: a hundred errors of one retry can be one person. When you do not know how many people it is, say so.

These are the defaults of the rest, each one apart; write your own to change one:

- **An error budget that is used up** informs, and does not hold new slices.
- **What is learned** is asked for what was urgent and for what came back, once its fix is in service. One improvement each.
- **Where it is written:** in the debt register, with the incident it comes from. If your team keeps its incidents elsewhere (Notion, incident.io), say where, and a person
  approves each note before it is sent.

An error that came back after its fix goes before a new one of the same weight: the test of that fix did not cover how it really happens.
