import { createHash } from 'node:crypto';
                                                                 
                                                                   
import { expressionRooms,                                            } from './group-expression.js';

const handle = (room         ) => createHash('sha256').update(JSON.stringify(room)).digest('hex').slice(0, 32);

/** Mounted exclusively behind the host's authenticated same-origin route. */
export async function expressionRoute(req                 , res                ,
  storage                  , service                         ) {
  const send = (status        , data        ) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.method === 'POST') {
      if (req.headers['x-psyche-settings'] !== '1' || !/^application\/json\b/i.test(req.headers['content-type'] || '') ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) return send(403, {});
      let body = '';
      for await (const buf of req) {
        body += buf;
        if (body.length > 1024) return send(413, {});
      }
      const update = JSON.parse(body);
      const match = expressionRooms(storage).find(v => handle(v.room) === update?.key);
      if (!match || !['enable','pause','stop','clear'].includes(update.action)) return send(400, {});
      service.configure(match.room, update.action, Date.now(), update.id);
    } else if (req.method !== 'GET') return send(405, {});
    send(200, { rooms: expressionRooms(storage).map(({room, title, live}) => ({
      key: handle(room), title, live, ...service.status(room),
    })) });
  } catch { send(400, {}); }
}


//# sourceURL=packages\core\src\expression-route.ts