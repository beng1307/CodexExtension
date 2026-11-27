import * as vscode from 'vscode';

const maxPrefix = 1200;
const maxSuffix = 400;

export function inlineAllowed(document: vscode.TextDocument): boolean {
  const fileName = document.uri.path.split('/').pop() ?? '';
  return !/^\.env(?:\.|$)|^\.envrc$|\.env$/i.test(fileName)
    && vscode.workspace.getConfiguration('codeAssistent', document.uri).get('inlineEnabled', true);
}

export function completionContext(
  document: vscode.TextDocument,
  position: vscode.Position,
  selected: vscode.SelectedCompletionInfo | undefined,
) {
  const range = selected?.range ?? new vscode.Range(position, position);
  const preview = selected?.text ?? '';
  const start = document.offsetAt(range.start);
  const end = document.offsetAt(range.end);
  const beforeCount = Math.max(0, maxPrefix - preview.length);
  const before = document.getText(new vscode.Range(
    document.positionAt(Math.max(0, start - beforeCount)), range.start,
  ));
  const suffix = document.getText(new vscode.Range(range.end, document.positionAt(end + maxSuffix)));
  return { range, preview, prefix: (before + preview).slice(-maxPrefix), suffix };
}

export function localCompletion(prefix: string, suffix: string, indentUnit: string): string {
  const line = prefix.slice(prefix.lastIndexOf('\n') + 1);
  const rest = suffix.split(/\r?\n/, 1)[0].trimStart();
  if (!rest && /^\s*console\.lo$/.test(line)) {
    return 'g("Hallo");';
  }
  if (!rest && /^\s*console\.log$/.test(line)) {
    return '("Hallo");';
  }

  const statement = /^(\s*)(for|if)\s*\($/.exec(line);
  if (!statement) {
    return '';
  }

  const [, indentation, keyword] = statement;
  const header = keyword === 'for' ? 'let i = 0; i < 10; i++' : 'condition';
  if (rest.startsWith(')')) {
    return header;
  }
  return rest ? '' : `${header}) {\n${indentation}${indentUnit}\n${indentation}}`;
}
