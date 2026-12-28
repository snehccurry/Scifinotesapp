// The styles a line or some words can have. The bar over a selection, the insert menu and the shortcuts sheet all
// read this list.
import type { IconName } from '../../app/Icon';
import type { RichEditor } from '../../editor/rich/rich';
import { listHere, toggleBullets, toggleTaskList } from '../../editor/rich/list';

export interface Style { id: string; title: string; words: string; icon: IconName; keys?: string; on(ed: RichEditor): boolean; run(ed: RichEditor): void }

const heading = (level: 1 | 2 | 3): Style => ({
  id: `heading${level}`, title: `Heading ${level}`, words: `title h${level} big`, icon: 'heading', keys: `Ctrl+Alt+${level}`,
  on: ({ editor }) => editor.isActive('heading', { level }),
  run: ({ editor }) => void editor.chain().toggleHeading({ level }).run(),
});

export const BLOCKS: Style[] = [
  { id: 'text', title: 'Text', words: 'plain normal paragraph', icon: 'page', keys: 'Ctrl+Alt+0', on: ({ editor }) => editor.isActive('paragraph') && !editor.isActive('listItem') && !editor.isActive('blockquote'), run: ({ editor }) => void editor.chain().clearNodes().run() },
  heading(1), heading(2), heading(3),
  { id: 'bullets', title: 'Bullet list', words: 'points unordered', icon: 'bullets', keys: 'Ctrl+Shift+8', on: ({ editor }) => { const l = listHere(editor); return !!l && !l.numbers && !l.box; }, run: ({ editor }) => void toggleBullets(editor) },
  { id: 'numbers', title: 'Numbered list', words: 'ordered steps 1 2 3', icon: 'numbers', keys: 'Ctrl+Shift+7', on: ({ editor }) => !!listHere(editor)?.numbers, run: ({ editor }) => void editor.chain().toggleOrderedList().run() },
  { id: 'tasks', title: 'To-do list', words: 'todo task checklist checkbox tick', icon: 'tasks', keys: 'Ctrl+Shift+9', on: ({ editor }) => !!listHere(editor)?.box, run: ({ editor }) => void toggleTaskList(editor) },
  // The words of a list item cannot become a quote where they are: they leave the list first, as for a heading or code.
  { id: 'quote', title: 'Quote', words: 'citation block', icon: 'quote', on: ({ editor }) => editor.isActive('blockquote'), run: ({ editor }) => void (editor.can().toggleBlockquote() ? editor.chain().toggleBlockquote() : editor.chain().clearNodes().toggleBlockquote()).run() },
  { id: 'code', title: 'Code', words: 'program python javascript monospace', icon: 'code', on: ({ editor }) => editor.isActive('codeBlock'), run: ({ editor }) => void editor.chain().toggleCodeBlock().run() },
];
export const WORDS: Style[] = [
  { id: 'bold', title: 'Bold', words: '', icon: 'bold', keys: 'Ctrl+B', on: ({ editor }) => editor.isActive('bold'), run: ({ editor }) => void editor.chain().toggleBold().run() },
  { id: 'italic', title: 'Italic', words: '', icon: 'italic', keys: 'Ctrl+I', on: ({ editor }) => editor.isActive('italic'), run: ({ editor }) => void editor.chain().toggleItalic().run() },
  { id: 'strike', title: 'Crossed out', words: '', icon: 'strike', keys: 'Ctrl+Shift+S', on: ({ editor }) => editor.isActive('strike'), run: ({ editor }) => void editor.chain().toggleStrike().run() },
  { id: 'codeWords', title: 'Code words', words: '', icon: 'code', keys: 'Ctrl+E', on: ({ editor }) => editor.isActive('code'), run: ({ editor }) => void editor.chain().toggleCode().run() },
];
