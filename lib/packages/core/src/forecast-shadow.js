                                                                   

// Forecast selection is diagnostic only. Never feed losses back to the model,
// change its predictionSource, or let a turn select its own comparator.
const DAY = 86_400_000;
const models = ['adjusted','group','individual','smooth']         ;
                                   
                                    
                                            
export function pairedErrors(s                        )                     {
  if (typeof s.priorNEff !== 'number' || !(s.priorNEff >= 6 && s.priorNEff < 25) ||
      s.predictionSource !== 'adjusted') return;
  const losses = {}          ;
  for (const m of models) {
    const x = s[m + 'Error'];
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) return;
    losses[m] = x;
  }
  return losses;
}

export function chooseFromFolds(first       , folds                  ) {
  const stable = folds.length === 4 && folds.every(pick => pick === first);
  return { stable, choice: stable ? first : 'adjusted'          };
}

export function selectForecast(days                   ) {
  const n = days.reduce((sum,d) => sum + d.n, 0);
  const pick = (omit        )        => {
    const totals = models.map(m => days.reduce((v,d,i) => v + (i === omit ? 0 : d.totals[m]),0));
    const best = Math.min(...totals);
    const winners = models.filter((_,i) => totals[i] <= best + 1e-10);
    return winners.length === 1 ? winners[0] : 'adjusted';
  };
  const first = pick(-1);
  const covered = days.filter(d => d.n > 0).length;
  const folds = covered === 4 && days.length === 4 ? days.map((_,i) => pick(i)) : [];
  return { n, covered, first, ...chooseFromFolds(first, folds) };
}

export class ForecastShadow {
                   cache = new Map                                                 ();

  compare(storage                  , role        , audience        , now        , s                        ) {
    const current = pairedErrors(s);
    if (!current || !Number.isFinite(now)) return;
    const end = Math.floor(now / DAY) * DAY;
    const start = end - 4 * DAY;
    const key = JSON.stringify([role,audience,end]);
    let selected = this.cache.get(key);
    if (selected === null) return;
    if (!selected) {
      const days           = Array.from({length:4}, () => ({
        n:0, totals:{adjusted:0,group:0,individual:0,smooth:0},
      }));
      // Bound the database work even for very busy rooms. Abstain if the
      // window is truncated. Only completed prior UTC cycles are candidates.
      const rows = storage.connection.prepare(
        "SELECT created_at, json_extract(sidecar_trace_json,'$.scp') AS s FROM turn_telemetry " +
        "WHERE role_id=? AND audience_id=? AND output_tokens>0 " +
        "AND julianday(created_at)>=julianday(?) AND julianday(created_at)<julianday(?) " +
        "AND json_valid(sidecar_trace_json) AND json_type(sidecar_trace_json,'$.scp')='object' " +
        "LIMIT 2049"
      ).all(role,audience,new Date(start).toISOString(),new Date(end).toISOString());
      if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value );
      if (rows.length > 2048) {
        this.cache.set(key, null);
        return;
      }
      for (const row of rows) {
        const d = days[Math.floor((Date.parse(String(row.created_at)) - start) / DAY)];
        if (!d) continue;
        const e = pairedErrors(JSON.parse(String(row.s)));
        if (!e) continue;
        d.n++;
        for (const m of models) d.totals[m] += e[m];
      }
      selected = selectForecast(days);
      this.cache.set(key, selected);
    }
    return { ...selected, windowEnd: end, error: current[selected.choice], baseline: current.adjusted };
  }
}


//# sourceURL=packages\core\src\forecast-shadow.ts