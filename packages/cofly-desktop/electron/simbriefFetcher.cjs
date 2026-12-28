const https = require('node:https');

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'CoFly-SharedCockpit/0.2' } }, (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (res.statusCode && res.statusCode >= 400) {
              const msg =
                parsed?.fetch?.status ||
                `SimBrief hata döndürdü (HTTP ${res.statusCode})`;
              reject(new Error(msg));
              return;
            }
            resolve(parsed);
          } catch {
            reject(new Error('SimBrief yanıtı okunamadı. Kullanıcı adını veya Pilot ID değerini kontrol edin.'));
          }
        });
      })
      .on('error', (err) => reject(err));
  });
}

/**
 * SimBrief Username veya Pilot ID ile resmi OFP uçuş planını çeker.
 */
async function fetchSimBriefOfp(pilotInput) {
  const clean = String(pilotInput || '').trim();
  if (!clean) {
    throw new Error('Lütfen SimBrief Kullanıcı Adı (Username) veya Pilot ID girin.');
  }

  const isNumericId = /^\d+$/.test(clean);
  const queryParam = isNumericId
    ? `userid=${encodeURIComponent(clean)}`
    : `username=${encodeURIComponent(clean)}`;

  const url = `https://www.simbrief.com/api/xml.fetcher.php?${queryParam}&json=1`;
  const data = await fetchJson(url);

  if (data?.fetch?.status && String(data.fetch.status).toLowerCase() !== 'success') {
    throw new Error(`SimBrief: ${data.fetch.status}`);
  }

  const general = data.general || {};
  const origin = data.origin || {};
  const dest = data.destination || {};
  const alt = Array.isArray(data.alternate) ? data.alternate[0] || {} : data.alternate || {};
  const atc = data.atc || {};
  const fuel = data.fuel || {};
  const weights = data.weights || {};
  const aircraft = data.aircraft || {};
  const navlogRaw = data.navlog?.fix;
  const fixes = Array.isArray(navlogRaw) ? navlogRaw : navlogRaw ? [navlogRaw] : [];

  const waypoints = fixes.slice(0, 18).map((fix) => ({
    ident: String(fix.ident || 'WPT'),
    altitudeFt: Number(fix.altitude_feet || 0),
    speedKt: Number(fix.ind_airspeed || 250),
  }));

  return {
    pilotInput: clean,
    callsign: String(atc.callsign || `${general.icao_airline || ''}${general.flight_number || ''}` || 'COFLY1'),
    flightNumber: String(`${general.icao_airline || ''}${general.flight_number || ''}` || 'CF001'),
    aircraftIcao: String(aircraft.icaocode || 'A320'),
    originIcao: String(origin.icao_code || 'LTFM'),
    originName: String(origin.name || ''),
    originRunway: String(origin.plan_rwy || ''),
    destIcao: String(dest.icao_code || 'LTAC'),
    destName: String(dest.name || ''),
    destRunway: String(dest.plan_rwy || ''),
    altIcao: String(alt.icao_code || 'LTBJ'),
    route: String(general.route || 'DCT'),
    cruiseAltitudeFt: Number(general.initial_altitude || 34000),
    costIndex: Number(general.costindex || 25),
    blockFuelKg: Math.round(Number(fuel.plan_ramp || 6500)),
    zfwKg: Math.round(Number(weights.est_zfw || 58000)),
    paxCount: Number(weights.pax_count_actual || weights.pax_count || 150),
    originMetar: String(origin.metar || ''),
    destMetar: String(dest.metar || ''),
    waypoints,
    fetchedBy: clean,
    timestampMs: Date.now(),
  };
}

module.exports = {
  fetchSimBriefOfp,
};
