import net from 'node:net';
import { SMTP_PORT } from '../playwright.config';

export interface Mail { to: string; text: string }

/** A mail server on this computer that keeps what it is sent. `refuse` answers "no" for an address, as a full mailbox does. */
export async function openMailbox(): Promise<{ mails: Mail[]; refuse: (rule: (to: string) => boolean) => void; close: () => Promise<void> }> {
  const mails: Mail[] = [], open = new Set<net.Socket>();
  let refused: (to: string) => boolean = () => false;
  const server = net.createServer(socket => {
    let buffer = '', to = '', body: string | null = null;
    const say = (line: string) => socket.write(`${line}\r\n`);
    open.add(socket);
    socket.on('close', () => open.delete(socket)).on('error', () => socket.destroy());
    socket.setEncoding('utf8').on('data', chunk => {
      buffer += chunk;
      for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (body !== null) {
          if (line !== '.') { body += `${line}\n`; continue; }
          mails.push({ to, text: body.replace(/=\n/g, '') });
          body = null;
          say('250 kept');
        } else if (/^EHLO/i.test(line)) say('250-mailbox\r\n250 AUTH PLAIN');
        else if (/^AUTH/i.test(line)) say('235 ok');
        else if (/^RCPT TO:/i.test(line)) { to = /<(.*?)>/.exec(line)?.[1] ?? ''; say(refused(to) ? '550 refused' : '250 ok'); }
        else if (/^DATA/i.test(line)) { body = ''; say('354 go on'); }
        else if (/^QUIT/i.test(line)) { say('221 bye'); socket.end(); }
        else say('250 ok');
      }
    });
    say('220 mailbox');
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(SMTP_PORT, '127.0.0.1', resolve));
  return {
    mails, refuse: rule => { refused = rule; },
    close: () => new Promise(resolve => { open.forEach(s => s.destroy()); server.close(() => resolve()); }),
  };
}
