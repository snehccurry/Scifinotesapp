export interface Template { title: string; about: string; text: string }

/** The day and time are filled in when a page is made. */
export function fillIn(text: string, now = new Date()): string {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', o).format(now);
  const words: Record<string, string> = {
    date: f({ day: 'numeric', month: 'long', year: 'numeric' }),
    day: f({ weekday: 'long' }),
    time: f({ hour: '2-digit', minute: '2-digit' }),
  };
  return text.replace(/\{\{ *(date|day|time) *\}\}/gi, (_, w: string) => words[w.toLowerCase()]);
}

export const BUILT_IN: Template[] = [
  {
    title: 'Lecture notes', about: 'Main points, questions, summary',
    text: '**Date:** {{day}}, {{date}}\\\n**Topic:** \n\n## Main points\n\n- \n\n## Details\n\n\n## Questions to ask\n\n- [ ] \n\n## In short\n\n> \n',
  },
  {
    title: 'Meeting', about: 'People, decisions, next steps',
    text: '**When:** {{date}}, {{time}}\\\n**Who:** \n\n## To talk about\n\n1. \n\n## Notes\n\n- \n\n## Decided\n\n- \n\n## Next steps\n\n- [ ] \n',
  },
  {
    title: 'Week plan', about: 'One line for each day',
    text: 'Week of {{date}}\n\n| Day | Plan | Notes |\n| :- | :- | :- |\n| Monday |  |  |\n| Tuesday |  |  |\n| Wednesday |  |  |\n| Thursday |  |  |\n| Friday |  |  |\n| Saturday |  |  |\n| Sunday |  |  |\n\n## Must happen this week\n\n- [ ] \n',
  },
  {
    title: 'Project', about: 'Goal, steps, log',
    text: '## Goal\n\n\n## Steps\n\n- [ ] \n\n## Open questions\n\n- \n\n## Log\n\n**{{date}}** Started.\n',
  },
  {
    title: 'Experiment', about: 'Question, set-up, readings, result',
    text: '**Date:** {{date}}\n\n## Question\n\n\n## What I expect\n\n\n## Set-up\n\n1. \n\n## Readings\n\n| Try | Set to | Measured | Notes |\n| :- | -: | -: | :- |\n| 1 |  |  |  |\n| 2 |  |  |  |\n| 3 |  |  |  |\n\n## Result\n\n\n',
  },
  {
    title: 'Book or film', about: 'What it says, what I think',
    text: '**Title:** \\\n**By:** \\\n**Finished:** \n\n## What it is about\n\n\n## Ideas to keep\n\n- \n\n## Words worth remembering\n\n> \n\n## What I think\n\n\n',
  },
];
