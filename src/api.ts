import { createHash } from 'node:crypto';
import * as vscode from 'vscode';

const section = 'codeAssistent';
const legacyKey = 'apiKey';

export function setting(name: string): string {
  const value = vscode.workspace.getConfiguration(section).inspect<string>(name)?.globalValue;
  return typeof value === 'string' ? value.trim() : '';
}

function parseEndpoint(value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('Gib eine vollständige HTTPS-URL ohne Zugangsdaten oder Fragment ein.');
  }
  return url;
}

function secretName(endpoint: URL): string {
  const hash = createHash('sha256').update(endpoint.href).digest('hex');
  return `apiKey:${hash}`;
}

async function request(
  endpoint: URL,
  model: string,
  key: string,
  instruction: string,
  input: object,
  signal?: AbortSignal,
): Promise<string> {
  const timeout = AbortSignal.timeout(15000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: instruction },
          { role: 'user', content: JSON.stringify(input) },
        ],
      }),
      redirect: 'error',
      signal: requestSignal,
    });
  } catch {
    throw new Error(timeout.aborted
      ? 'Der API-Anbieter hat zu lange für die Antwort gebraucht.'
      : 'Der API-Endpunkt ist nicht erreichbar. Prüfe die URL und die Verbindung.');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('Der API-Anbieter hat den Zugriff abgelehnt. Prüfe den Schlüssel und die Modellberechtigung.');
  }
  if (response.status === 429) {
    const result = await response.json().catch(() => undefined) as {
      error?: { code?: unknown; type?: unknown };
    } | undefined;
    const code = [result?.error?.code, result?.error?.type].find(
      (value): value is string => typeof value === 'string' && /^[a-z0-9_]{1,80}$/i.test(value),
    );
    if (code === 'insufficient_quota' || code === 'credit_balance_exhausted') {
      throw new Error(`Die API meldet ein Guthaben- oder Nutzungslimit (HTTP 429, ${code}). Prüfe die API-Abrechnung der Organisation deines Schlüssels.`);
    }
    const detail = code ? `HTTP 429, ${code}` : 'HTTP 429';
    throw new Error(`Die API hat die Anfrage wegen eines Limits abgelehnt (${detail}).`);
  }
  if (!response.ok) {
    throw new Error(`Der API-Anbieter meldet HTTP ${response.status}. Prüfe Endpunkt und Modell.`);
  }

  const result = await response.json().catch(() => undefined) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  } | undefined;
  const content = result?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error(timeout.aborted
      ? 'Der API-Anbieter hat zu lange für die Antwort gebraucht.'
      : 'Der API-Anbieter hat keine Textantwort geliefert.');
  }
  return content;
}

export async function askApi(
  secrets: vscode.SecretStorage,
  instruction: string,
  input: object,
  signal: AbortSignal,
): Promise<string | undefined> {
  const endpoint = setting('endpoint');
  if (!endpoint) {
    return undefined;
  }

  const url = parseEndpoint(endpoint);
  const model = setting('model');
  const key = await secrets.get(secretName(url));
  signal.throwIfAborted();
  if (!model || !key) {
    throw new Error('Öffne „Code-Assistent: Einrichten“, um für diesen Endpunkt Modell und API-Schlüssel zu hinterlegen.');
  }

  return request(url, model, key, instruction, input, signal);
}

export async function setup(secrets: vscode.SecretStorage): Promise<void> {
  const endpoint = await vscode.window.showInputBox({
    title: 'Code-Assistent einrichten · 1/3',
    prompt: 'Vollständige HTTPS-URL des Chat-Completions-Endpunkts',
    value: setting('endpoint'),
    ignoreFocusOut: true,
    validateInput: (value) => {
      try {
        parseEndpoint(value.trim());
        return undefined;
      } catch (error) {
        return message(error);
      }
    },
  });
  if (endpoint === undefined) {
    return;
  }

  const url = parseEndpoint(endpoint.trim());
  const modelInput = await vscode.window.showInputBox({
    title: 'Code-Assistent einrichten · 2/3',
    prompt: 'Modellkennung des API-Anbieters',
    value: setting('model'),
    ignoreFocusOut: true,
    validateInput: (value) => value.trim() ? undefined : 'Gib eine Modellkennung ein.',
  });
  if (modelInput === undefined) {
    return;
  }

  const storedKey = await secrets.get(secretName(url));
  const previousKey = storedKey ? undefined : await secrets.get(legacyKey);
  const keyInput = await vscode.window.showInputBox({
    title: 'Code-Assistent einrichten · 3/3',
    prompt: storedKey
      ? 'Neuer API-Schlüssel oder leer lassen, um den gespeicherten Schlüssel dieses Endpunkts zu verwenden'
      : previousKey
        ? 'Neuer API-Schlüssel oder leer lassen, um die Übernahme deines bisherigen Schlüssels zu bestätigen'
        : `API-Schlüssel für ${url.host}`,
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) => value.trim() || storedKey || previousKey ? undefined : 'Gib einen API-Schlüssel ein.',
  });
  if (keyInput === undefined) {
    return;
  }

  let key = keyInput.trim() || storedKey;
  const migrating = !key && Boolean(previousKey);
  if (migrating) {
    const choice = await vscode.window.showWarningMessage(
      `Bisherigen API-Schlüssel für den Endpunkt auf ${url.host} verwenden?`,
      { modal: true },
      'Schlüssel verwenden',
    );
    if (choice !== 'Schlüssel verwenden') {
      return;
    }
    key = previousKey;
  }
  if (!key) {
    return;
  }

  const model = modelInput.trim();
  const connectionKey = key;
  const tested = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: 'Code-Assistent prüft die API-Verbindung',
    cancellable: true,
  }, async (_progress, token) => {
    const requestController = new AbortController();
    const cancellation = token.onCancellationRequested(() => requestController.abort());
    try {
      if (token.isCancellationRequested) {
        return false;
      }
      await request(url, model, connectionKey, 'Antworte mit OK.', { test: 'Verbindungstest' }, requestController.signal);
      return !token.isCancellationRequested;
    } catch (error) {
      if (token.isCancellationRequested) {
        return false;
      }
      throw error;
    } finally {
      cancellation.dispose();
    }
  });
  if (!tested) {
    return;
  }

  const config = vscode.workspace.getConfiguration(section);
  await secrets.store(secretName(url), key);
  await config.update('model', model, vscode.ConfigurationTarget.Global);
  await config.update('endpoint', url.href, vscode.ConfigurationTarget.Global);
  if (migrating) {
    await secrets.delete(legacyKey);
  }
  void vscode.window.showInformationMessage('API-Verbindung geprüft. Der Code-Assistent ist eingerichtet.');
}

export async function saveKey(secrets: vscode.SecretStorage): Promise<void> {
  const endpoint = setting('endpoint');
  if (!endpoint) {
    return setup(secrets);
  }

  const url = parseEndpoint(endpoint);
  const key = await vscode.window.showInputBox({
    prompt: `API-Schlüssel für ${url.host}`,
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) => value.trim() ? undefined : 'Gib einen API-Schlüssel ein.',
  });
  if (key?.trim()) {
    await secrets.store(secretName(url), key.trim());
    void vscode.window.showInformationMessage(`API-Schlüssel für ${url.host} gespeichert.`);
  }
}

export async function clearKey(secrets: vscode.SecretStorage): Promise<void> {
  const endpoint = setting('endpoint');
  if (endpoint) {
    const url = parseEndpoint(endpoint);
    await secrets.delete(secretName(url));
  }
  await secrets.delete(legacyKey);
  void vscode.window.showInformationMessage('API-Schlüssel für den ausgewählten Endpunkt gelöscht.');
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Die Anfrage konnte nicht abgeschlossen werden.';
}
