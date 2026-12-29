import { build as b, type AircraftProfile, type ControlDef } from './profile.js';

const ELEC = 'electrical';
const FUEL = 'fuel';
const HYD = 'hydraulics';
const AIR = 'air';
const ICE = 'antiIce';
const ADIRS = 'adirs';
const APU = 'apu';
const ENG = 'engine';
const FCTL = 'flightControls';
const LIGHT = 'lights';
const FCU = 'fcu';
const EFIS = 'efis';
const ECAM = 'ecam';
const RADIO = 'radio';
const MISC = 'misc';
const FIRE = 'fire';
const GROUND = 'ground';
const TABLET = 'tablet';
const ATC = 'atc';

const ON_GROUND = { name: 'SIM ON GROUND', equals: 1 };
const simState = (id: string, group: string, en: string, tr: string, name: string, unit: string, x: Parameters<typeof b.simvar>[8] = {}): ControlDef =>
  b.simvar(id, group, en, tr, 'state', name, unit, null, { epsilon: 0.1, evidence: 'verified', ...x });

/** Uçağın çevresindeki ekipman. Pilot uçağın dışında yürürken elle yaptığı işlemler de bu değişkenlerden izlenir. */
const ground: ControlDef[] = [
  simState('ground.chocks', GROUND, 'Wheel chocks', 'Tekerlek takozları', 'COVER ON:0', 'bool', { gate: ON_GROUND }),
  simState('ground.engineCovers', GROUND, 'Engine covers', 'Motor kapakları', 'COVER ON:1', 'bool', { gate: ON_GROUND }),
  simState('ground.pitotCovers', GROUND, 'Pitot covers', 'Pitot kılıfları', 'COVER ON:2', 'bool', { gate: ON_GROUND }),
  b.button('ground.gpu', GROUND, 'Ground power unit', 'Yer güç ünitesi (GPU)', 'ini_gpu_avail'),
  // Kapı açılması saniyeler sürer; hedef değişken komutu anında gösterdiği için eşitleme animasyonu beklemez.
  ...['Door 1L|Kapı 1L', 'Main door 2|Ana kapı 2', 'Main door 3|Ana kapı 3', 'Main door 4|Ana kapı 4', 'Overwing exit 1|Kanat üstü çıkış 1',
    'Overwing exit 2|Kanat üstü çıkış 2', 'Cargo door 1|Kargo kapısı 1', 'Cargo door 2|Kargo kapısı 2'].map((label, n) => {
    const [en, tr] = label.split('|');
    return simState(`door.${n}`, GROUND, en, tr, `INTERACTIVE POINT GOAL:${n}`, 'percent over 100');
  }),
];

/** Tabletin uçağa yazdığı değerler. Sayfaların kendisi dışarıya kapalıdır; bu yüzden pilotlar farklı sayfalarda çalışabilir. */
const tablet: ControlDef[] = [
  b.button('payload.business', TABLET, 'Business class payload', 'Business yolcu yükü', 'ini_pax_bussiness', { epsilon: 1 }),
  b.button('payload.economy1', TABLET, 'Economy payload 1', 'Ekonomi yolcu yükü 1', 'ini_pax_economy_1', { epsilon: 1 }),
  b.button('payload.economy2', TABLET, 'Economy payload 2', 'Ekonomi yolcu yükü 2', 'ini_pax_economy_2', { epsilon: 1 }),
  b.button('tablet.irsTime', TABLET, 'IRS alignment time', 'IRS hizalama süresi', 'ini_irs_alignment_time'),
  b.button('tablet.accelHeight', TABLET, 'Acceleration height', 'Hızlanma irtifası', 'ini_accel_height_options', { epsilon: 1 }),
  b.button('tablet.linkedInstruments', TABLET, 'Linked instruments', 'Bağlı göstergeler', 'ini_linked_instruments'),
  b.button('tablet.nosewheelRudder', TABLET, 'Rudder controls tiller', 'Dümenle burun tekeri', 'ini_nsw_setting'),
  b.button('tablet.autoTiller', TABLET, 'Auto tiller disconnect', 'Otomatik tiller ayırma', 'inib_auto_tiller_disconnect'),
  b.button('tablet.metric', TABLET, 'Weight unit', 'Ağırlık birimi', 'ini_is_metric'),
  b.button('tablet.cabinLight', TABLET, 'Cabin light', 'Kabin ışığı', 'ini_potentiometer_92', { epsilon: 1 }),
  // Değerler gönder işaretinden önce gelmelidir; uçak işareti görünce hepsini birden MCDU'ya taşır.
  b.button('takeoff.v1', TABLET, 'Tablet V1', 'Tablet V1', 'fmgs_v1_perf', { epsilon: 0.4 }),
  b.button('takeoff.vr', TABLET, 'Tablet VR', 'Tablet VR', 'fmgs_vr_perf', { epsilon: 0.4 }),
  b.button('takeoff.v2', TABLET, 'Tablet V2', 'Tablet V2', 'fmgs_v2_perf', { epsilon: 0.4 }),
  b.button('takeoff.flex', TABLET, 'Tablet FLEX temperature', 'Tablet FLEX sıcaklığı', 'fmgs_flex_perf', { epsilon: 0.4 }),
  b.button('takeoff.send', TABLET, 'Send takeoff data to FMGS', "Kalkış verisini FMGS'e gönderme", 'fmgs_send_to_perf'),
];

const electrical: ControlDef[] = [
  b.button('elec.bat1', ELEC, 'Battery 1', 'Akü 1', 'ini_ovhd_elec_bat_1_pb_is_auto_switch'),
  b.button('elec.bat2', ELEC, 'Battery 2', 'Akü 2', 'ini_ovhd_elec_bat_2_pb_is_auto_switch'),
  b.simvar('elec.extPower', ELEC, 'External power', 'Dış güç', 'state', 'EXTERNAL POWER ON:1', 'bool', { to: 'toggleEvent', name: 'TOGGLE_EXTERNAL_POWER' }, { evidence: 'verified' }),
  b.button('elec.gen1', ELEC, 'Generator 1', 'Jeneratör 1', 'ini_eng1_gen_on'),
  b.button('elec.gen2', ELEC, 'Generator 2', 'Jeneratör 2', 'ini_eng2_gen_on'),
  b.button('elec.apuGen', ELEC, 'APU generator', 'APU jeneratörü', 'ini_apu_gen_on'),
  b.button('elec.busTie', ELEC, 'Bus tie', 'Bus tie', 'ini_bus_tie'),
  b.button('elec.acEss', ELEC, 'AC ESS feed', 'AC ESS feed', 'ini_ac_ess_feed'),
  b.button('elec.commercial', ELEC, 'Commercial', 'Commercial', 'ini_commercial_on'),
  b.button('elec.galley', ELEC, 'Galley and cabin', 'Galley ve kabin', 'ini_galley_shed'),
];

const adirs: ControlDef[] = [1, 2, 3].flatMap((n) => [
  b.selector(`adirs.ir${n}Mode`, ADIRS, `IR ${n} mode selector`, `IR ${n} mod seçici`, `AIRLINER_ADIRS_${n}`, `ini_irs${n}_state`),
  b.button(`adirs.adr${n}`, ADIRS, `ADR ${n}`, `ADR ${n}`, `ini_adr${n}_button`),
]);

const apu: ControlDef[] = [
  b.button('apu.master', APU, 'APU master switch', 'APU ana anahtarı', 'ini_apu_master_switch'),
  b.button('apu.start', APU, 'APU start', 'APU start', 'ini_apu_start_button'),
  b.button('apu.bleed', APU, 'APU bleed', 'APU bleed', 'ini_apu_bleed_button'),
];

const fuel: ControlDef[] = [
  b.button('fuel.leftPump1', FUEL, 'Left tank pump 1', 'Sol tank pompa 1', 'ini_inner_tank_left'),
  b.button('fuel.leftPump2', FUEL, 'Left tank pump 2', 'Sol tank pompa 2', 'ini_outer_tank_left'),
  b.button('fuel.rightPump1', FUEL, 'Right tank pump 1', 'Sağ tank pompa 1', 'ini_inner_tank_right'),
  b.button('fuel.rightPump2', FUEL, 'Right tank pump 2', 'Sağ tank pompa 2', 'ini_outer_tank_right'),
  b.button('fuel.centerPump1', FUEL, 'Center tank pump 1', 'Orta tank pompa 1', 'ini_center_tank_left'),
  b.button('fuel.centerPump2', FUEL, 'Center tank pump 2', 'Orta tank pompa 2', 'ini_center_tank_right'),
  b.button('fuel.crossfeed', FUEL, 'Crossfeed', 'Crossfeed', 'ini_xfeed_transfer_on'),
  b.button('fuel.centerMode', FUEL, 'Center tank mode', 'Orta tank modu', 'ini_center_tank_fuel_xfr'),
  // Motor çalışmıyorken yakıtı iki pilot da tabletten yükleyebilir. Motor çalışınca miktar tüketimin sonucudur ve uçuran uçaktan izlenir.
  ...(['CENTER', 'LEFT MAIN', 'RIGHT MAIN', 'LEFT AUX', 'RIGHT AUX'] as const).flatMap((tank) => {
    const key = tank.toLowerCase().replace(' ', '');
    const quantity = (id: string, kind: 'state' | 'derived', running: number, en: string, tr: string): ControlDef =>
      b.simvar(id, FUEL, `${en} ${tank.toLowerCase()}`, `${tr} ${tank.toLowerCase()}`, kind, `FUEL TANK ${tank} QUANTITY`, 'gallons', null,
        { epsilon: 6, evidence: 'verified', gate: { name: 'GENERAL ENG COMBUSTION:1', equals: running } });
    return [quantity(`fuel.load.${key}`, 'state', 0, 'Fuel loading', 'Yakıt yükleme'), quantity(`fuel.qty.${key}`, 'derived', 1, 'Fuel quantity', 'Yakıt miktarı')];
  }),
];

const hydraulics: ControlDef[] = [
  b.button('hyd.eng1Pump', HYD, 'Engine 1 pump (green)', 'Motor 1 pompası (yeşil)', 'ini_eng1_green_pump_on'),
  b.button('hyd.eng2Pump', HYD, 'Engine 2 pump (yellow)', 'Motor 2 pompası (sarı)', 'ini_eng2_yellow_pump_on'),
  b.button('hyd.bluePump', HYD, 'Blue electric pump', 'Mavi elektrik pompası', 'ini_eng1_blue_pump_on'),
  b.button('hyd.yellowElec', HYD, 'Yellow electric pump', 'Sarı elektrik pompası', 'ini_eng2_yellow_elec_pump_pb'),
  b.button('hyd.ptu', HYD, 'PTU', 'PTU', 'ini_hyd_ptu1_state'),
];

const air: ControlDef[] = [
  b.button('air.pack1', AIR, 'Pack 1', 'Pack 1', 'ini_pack1_button'),
  b.button('air.pack2', AIR, 'Pack 2', 'Pack 2', 'ini_pack2_button'),
  b.button('air.eng1Bleed', AIR, 'Engine 1 bleed', 'Motor 1 bleed', 'ini_engine1_bleed'),
  b.button('air.eng2Bleed', AIR, 'Engine 2 bleed', 'Motor 2 bleed', 'ini_engine2_bleed'),
  b.selector('air.crossbleed', AIR, 'Crossbleed selector', 'Crossbleed seçici', 'AIRLINER_AC_XBLEED', 'ini_xbleed_mode'),
  b.inputState('air.packFlow', AIR, 'Pack flow', 'Pack flow', 'AIRLINER_AC_PACK_FLOW'),
  b.button('air.ramAir', AIR, 'Ram air', 'Ram air', 'ini_ram_air_on'),
  b.selector('air.tempCockpit', AIR, 'Cockpit temperature', 'Kokpit sıcaklığı', 'AIRLINER_AIR_COND_1', 'ini_aircond_lvl_1', { epsilon: 0.05 }),
  b.selector('air.tempFwd', AIR, 'Forward cabin temperature', 'Ön kabin sıcaklığı', 'AIRLINER_AIR_COND_2', 'ini_aircond_lvl_2', { epsilon: 0.05 }),
  b.selector('air.tempAft', AIR, 'Aft cabin temperature', 'Arka kabin sıcaklığı', 'AIRLINER_AIR_COND_3', 'ini_aircond_lvl_3', { epsilon: 0.05 }),
  b.selector('air.landingElevation', AIR, 'Landing elevation', 'İniş yüksekliği', 'AIRLINER_PRESS_LDG_ELEV', 'ini_ldg_elev_knob', { epsilon: 0.05 }),
  b.button('air.hotAir', AIR, 'Hot air', 'Sıcak hava', 'ini_hot_air_supply1_on'),
  b.button('air.cargoHotAir', AIR, 'Aft cargo hot air', 'Arka kargo sıcak hava', 'ini_bulk_hot_air_state'),
  b.button('air.cargoIsolation', AIR, 'Aft cargo isolation valve', 'Arka kargo izolasyon vanası', 'ini_bulk_isol_valve'),
  b.button('air.tempCargo', AIR, 'Aft cargo temperature', 'Arka kargo sıcaklığı', 'ini_aircond_lvl_4', { epsilon: 0.05 }),
  b.eventState('air.pressureMode', AIR, 'Cabin pressure mode', 'Kabin basınç modu', 'ini_cabin_man_press', { to: 'toggle', name: 'L:INI_CABIN_MAN_PRESS_BUTTON' }),
  b.button('air.manualVs', AIR, 'Manual cabin V/S', 'Elle kabin V/S', 'ini_man_vs_control_switch'),
  b.button('air.ditching', AIR, 'Ditching', 'Ditching', 'ini_ditching_state'),
  b.button('air.ventBlower', AIR, 'Avionics blower', 'Aviyonik üfleyici', 'ini_vent_blower_state'),
  b.button('air.ventExtract', AIR, 'Avionics extract', 'Aviyonik emiş', 'ini_cabin_extract_valve_button'),
  b.button('air.cabinFans', AIR, 'Cabin fans', 'Kabin fanları', 'ini_cabin_fans_button'),
];

const antiIce: ControlDef[] = [
  b.button('ice.wing', ICE, 'Wing anti-ice', 'Kanat buz önleme', 'ini_wing_anti_ice'),
  b.button('ice.eng1', ICE, 'Engine 1 anti-ice', 'Motor 1 buz önleme', 'ini_eng1_anti_ice'),
  b.button('ice.eng2', ICE, 'Engine 2 anti-ice', 'Motor 2 buz önleme', 'ini_eng2_anti_ice'),
  b.button('ice.probe', ICE, 'Probe and window heat', 'Prob ve cam ısıtma', 'ini_probe_heat'),
  b.selector('wiper.left', ICE, 'Captain wiper', 'Kaptan sileceği', 'AIRLINER_WIPER_CPT', 'cpt_wiper_switch'),
  b.selector('wiper.right', ICE, 'First officer wiper', 'Yardımcı pilot sileceği', 'AIRLINER_WIPER_FO', 'fo_wiper_switch'),
];

const lights: ControlDef[] = [
  b.selector('light.strobe', LIGHT, 'Strobe', 'Strobe', 'AIRLINER_LT_STROBE', 'ini_strobe_light_switch'),
  b.selector('light.beacon', LIGHT, 'Beacon', 'Beacon', 'INSTRUMENT_LT_BEACON_IE_ID', 'ini_beacon_light_switch'),
  b.selector('light.wing', LIGHT, 'Wing', 'Kanat', 'INSTRUMENT_LT_WING_IE_ID', 'ini_wing_light_switch'),
  b.selector('light.navLogo', LIGHT, 'Nav and logo', 'Nav ve logo', 'AIRLINER_LT_NAVLOGO', 'ini_logo_light_switch'),
  b.selector('light.turnoff', LIGHT, 'Runway turnoff', 'Pist çıkış', 'INSTRUMENT_LT_RWYTURN_IE_ID', 'ini_turnoff_light_switch'),
  b.selector('light.landingLeft', LIGHT, 'Landing left', 'Sol iniş ışığı', 'AIRLINER_LT_LDG_L', 'a320_landing_light_switch_left'),
  b.selector('light.landingRight', LIGHT, 'Landing right', 'Sağ iniş ışığı', 'AIRLINER_LT_LDG_R', 'a320_landing_light_switch_right'),
  b.selector('light.nose', LIGHT, 'Nose', 'Burun', 'AIRLINER_LT_TAXI', 'ini_taxi_light_switch'),
  b.selector('light.dome', LIGHT, 'Dome', 'Tavan', 'AIRLINER_LT_DOME', 'ini_dome_light_switch'),
  b.selector('light.annunciator', LIGHT, 'Annunciator', 'İkaz ışıkları', 'AIRLINER_LT_ANN', 'ini_annlt_switch'),
  b.selector('light.compass', LIGHT, 'Standby compass', 'Yedek pusula', 'INSTRUMENT_LT_STBYCOMPASS_IE_ID', 'ini_standby_compass_switch'),
  b.selector('sign.seatbelts', LIGHT, 'Seat belt signs', 'Kemer ikazı', 'AIRLINER_LT_SIGN_SEATBELTS', 'ini_seatbelts_switch'),
  b.selector('sign.noSmoking', LIGHT, 'No smoking signs', 'Sigara ikazı', 'AIRLINER_LT_SIGN_NOSMOKING', 'ini_no_smoking_switch'),
  b.button('sign.emergencyExit', LIGHT, 'Emergency exit lights', 'Acil çıkış ışıkları', 'ini_emer_exit_switch'),
];

const flightControls: ControlDef[] = [
  ...([['elac1', 'ELAC 1'], ['elac2', 'ELAC 2'], ['sec1', 'SEC 1'], ['sec2', 'SEC 2'], ['sec3', 'SEC 3'], ['fac1', 'FAC 1'], ['fac2', 'FAC 2']] as const)
    .map(([key, name]) => b.button(`fctl.${key}`, FCTL, name, name, `a320_${key}_status`)),
  // Event yüzde olarak okunur ama 0-16384 ölçeğinde yazılır; beş kademe eşit aralıklıdır.
  b.simvar('fctl.flaps', FCTL, 'Flap lever', 'Flap kolu', 'state', 'FLAPS HANDLE INDEX', 'number', { to: 'input', name: 'HANDLING_FLAPS', scale: 4096 },
    { evidence: 'verified', epsilon: 0.1 }),
  // Kol açılınca uçak kurulu durumu kendisi kaldırır; bu yüzden önce kol, sonra kurulu durum uygulanır.
  b.eventState('fctl.speedbrake', FCTL, 'Speed brake lever', 'Speed brake kolu', 'ini_spoilers_handle_position', { to: 'event', name: 'SPOILERS_SET', encode: 'position16k' }, { epsilon: 0.01 }),
  b.eventState('fctl.spoilersArmed', FCTL, 'Ground spoilers armed', 'Yer spoiler kurulu', 'ini_spoilers_armed', { to: 'event', name: 'SPOILERS_ARM_SET' }),
  b.button('fctl.turbulenceDamper', FCTL, 'Turbulence damper', 'Türbülans sönümleyici', 'ini_turb_damper_state'),
  b.button('fctl.tillerDisconnect', FCTL, 'Tiller disconnect', 'Tiller ayırma', 'ini_tiller_disc'),
  // Uçak trimi yalnızca bu kokpit eventinden kabul eder. Havada trimi uçuş kontrol bilgisayarları yönetir; oradaki yazma otomatik trimle çakışırdı.
  b.simvar('fctl.pitchTrim', FCTL, 'Pitch trim', 'Yunuslama trimi', 'state', 'ELEVATOR TRIM POSITION', 'degrees', { to: 'input', name: 'AIRLINER_ELEVATORTRIM', scale: 16384 / 13.5, nonZero: true },
    { epsilon: 0.12, evidence: 'verified', gate: { name: 'SIM ON GROUND', equals: 1 }, note: 'Yerde eşitlenir; havada trimi her uçakta otomatik trim yönetir.' }),
  b.simvar('fctl.rudderTrim', FCTL, 'Rudder trim', 'Dümen trimi', 'derived', 'RUDDER TRIM PCT', 'percent over 100', null, { epsilon: 0.01, evidence: 'verified' }),
];

const engine: ControlDef[] = [
  // Kolun yeri kademelere göre ortak ölçekte taşınır: rölanti 25, CL 50, FLX/MCT 75, TOGA 100.
  ...[1, 2].map((n): ControlDef => ({
    id: `engine.thrust${n}`, group: ENG, label: { en: `Thrust lever ${n}`, tr: `Gaz kolu ${n}` }, kind: 'axis', epsilon: 0.35,
    read: { from: 'lever', engine: n, mode: `L:ini_engine${n}_mode`, climb: 'L:ini_lever_in_cl' },
    write: { to: 'event', name: `THROTTLE${n}_AXIS_SET_EX1`, encode: 'axis16k' },
    evidence: 'verified',
  })),
  // Ters itki ayrı bir olaydır. Uçuran uçaktan izlenir ki kolun kendisi ters itkiye geçiren donanımda olay ikinci kez gönderilip geri çevrilmesin.
  {
    id: 'engine.reverse', group: ENG, label: { en: 'Reverse thrust', tr: 'Ters itki' }, kind: 'derived', epsilon: 0.5,
    read: { from: 'var', name: 'L:ini_engine1_mode', unit: 'number', equals: 5 },
    write: { to: 'toggleEvent', name: 'THROTTLE_REVERSE_THRUST_TOGGLE' }, evidence: 'verified',
  },
  b.selector('engine.mode', ENG, 'Engine mode selector', 'Motor mod seçici', 'AIRLINER_ENG_MODE', 'ini_ignition_knob'),
  b.button('engine.master1', ENG, 'Engine master 1', 'Motor master 1', 'ini_mixture_ratio1_handle'),
  b.button('engine.master2', ENG, 'Engine master 2', 'Motor master 2', 'ini_mixture_ratio2_handle'),
];

const gearAndBrakes: ControlDef[] = [
  b.eventState('gear.lever', MISC, 'Landing gear lever', 'İniş takımı kolu', 'ini_gear_handle_status', { to: 'event', name: 'GEAR_DOWN', zero: 'GEAR_UP' }, { epsilon: 0.1, lockedOnGround: 1 }),
  b.simvar('brake.parking', MISC, 'Parking brake', 'Park freni', 'state', 'BRAKE PARKING POSITION', 'bool', { to: 'event', name: 'PARKING_BRAKE_SET' }, { epsilon: 0.1, evidence: 'verified' }),
  b.button('brake.antiskid', MISC, 'Anti-skid and nosewheel steering', 'Anti-skid ve burun tekeri', 'ini_antiskid_switch'),
  b.button('brake.fan', MISC, 'Brake fan', 'Fren fanı', 'ini_brake_fan_on'),
  b.button('brake.auto', MISC, 'Autobrake', 'Otomatik fren', 'ini_autobrake_level', { note: 'Uçak yalnızca yeşil hidrolik basınç varken kabul eder.' }),
];

const FCU_DIAL = 'Boşta (tireli) gösterimde değer pilotun seçimi olmadığı için eşitlenmez.';
const fcu: ControlDef[] = [
  b.button('fcu.fd1', FCU, 'Flight director 1', 'Flight director 1', 'ini_fd1_on'),
  b.button('fcu.fd2', FCU, 'Flight director 2', 'Flight director 2', 'ini_fd2_on'),
  b.press('fcu.spdMach', FCU, 'SPD/MACH', 'SPD/MACH', 'INI_SPD_MACH_BUTTON', { pressInput: 'AIRLINER_FCU_SPD_MACH' }),
  b.press('fcu.trkFpa', FCU, 'HDG-V/S / TRK-FPA', 'HDG-V/S / TRK-FPA', 'INI_FCU_HDG_VS_COMMAND', { pressInput: 'AIRLINER_FCU_TRK_FPA' }),
  b.press('fcu.metric', FCU, 'Metric altitude', 'Metrik irtifa', 'INI_FCU_ALTITUDE_MODE_COMMAND', { pressInput: 'AIRLINER_METRIC_ALT' }),
  b.button('fcu.speed', FCU, 'Selected speed', 'Seçili hız', 'ini_airspeed_dial', { epsilon: 0.4, gate: { name: 'L:ini_airspeed_is_mach', equals: 0 }, valid: [10, 1000], note: FCU_DIAL }),
  b.button('fcu.mach', FCU, 'Selected Mach', 'Seçili Mach', 'ini_airspeed_dial', { epsilon: 0.004, gate: { name: 'L:ini_airspeed_is_mach', equals: 1 }, valid: [0, 2] }),
  b.button('fcu.heading', FCU, 'Selected heading', 'Seçili baş', 'ini_heading_dial', { epsilon: 0.4, gate: { name: 'L:ini_track_fpa_state', equals: 0 }, note: FCU_DIAL }),
  b.button('fcu.track', FCU, 'Selected track', 'Seçili track', 'ini_trk_dial', { epsilon: 0.4, gate: { name: 'L:ini_track_fpa_state', equals: 1 } }),
  b.button('fcu.altitude', FCU, 'Selected altitude', 'Seçili irtifa', 'ini_altitude_dial', { epsilon: 10 }),
  b.button('fcu.verticalSpeed', FCU, 'Selected vertical speed', 'Seçili dikey hız', 'ini_vvi_dial', { epsilon: 10, gate: { name: 'L:INI_FCU_VS_DASHED', equals: 0 }, note: FCU_DIAL }),
  b.button('fcu.flightPathAngle', FCU, 'Selected FPA', 'Seçili FPA', 'ini_fpa_dial', { epsilon: 0.04, gate: { name: 'L:INI_FCU_VS_DASHED', equals: 0 }, note: FCU_DIAL }),
  b.press('fcu.speedPull', FCU, 'Speed knob pull', 'Hız düğmesi çekme', 'INI_FCU_SELECTED_SPEED_BUTTON', { pressInput: 'INSTRUMENT_FCU_SPD_PULL' }),
  b.press('fcu.speedPush', FCU, 'Speed knob push', 'Hız düğmesi basma', 'INI_FCU_MANAGED_SPEED_BUTTON', { pressInput: 'INSTRUMENT_FCU_SPD_PUSH' }),
  b.press('fcu.headingPull', FCU, 'Heading knob pull', 'Baş düğmesi çekme', 'INI_FCU_SELECTED_HEADING_BUTTON', { pressInput: 'INSTRUMENT_FCU_HDG_PULL' }),
  b.press('fcu.headingPush', FCU, 'Heading knob push', 'Baş düğmesi basma', 'INI_FCU_MANAGED_HEADING_BUTTON', { pressInput: 'INSTRUMENT_FCU_HDG_PUSH' }),
  b.press('fcu.altitudePull', FCU, 'Altitude knob pull', 'İrtifa düğmesi çekme', 'INI_FCU_ALTITUDE_PULL_COMMAND', { pressInput: 'INSTRUMENT_FCU_ALT_PULL' }),
  b.press('fcu.altitudePush', FCU, 'Altitude knob push', 'İrtifa düğmesi basma', 'INI_FCU_ALTITUDE_PUSH_COMMAND', { pressInput: 'INSTRUMENT_FCU_ALT_PUSH' }),
  b.press('fcu.verticalSpeedPull', FCU, 'V/S knob pull', 'V/S düğmesi çekme', 'AP9_BUTTON', { pressInput: 'INSTRUMENT_FCU_VS_PULL' }),
  b.press('fcu.verticalSpeedPush', FCU, 'V/S knob push', 'V/S düğmesi basma', 'INI_FCU_PUSH_COMMAND', { pressInput: 'INSTRUMENT_FCU_VS_PUSH' }),
  b.press('fcu.loc', FCU, 'LOC', 'LOC', 'AP6_BUTTON', { pressInput: 'AIRLINER_FCU_SEL_LOC' }),
  b.press('fcu.approach', FCU, 'APPR', 'APPR', 'AP7_BUTTON', { pressInput: 'AIRLINER_FCU_SEL_APPR' }),
  b.press('fcu.expedite', FCU, 'EXPED', 'EXPED', 'A320_FCU_EXPEDITE_COMMAND', { pressInput: 'AIRLINER_FCU_SEL_EXPED' }),
  b.press('fcu.ap1', FCU, 'AP 1 button', 'AP 1 düğmesi', 'INI_AP1_BUTTON', { pressInput: 'AIRLINER_FCU_SEL_AP1' }),
  b.press('fcu.ap2', FCU, 'AP 2 button', 'AP 2 düğmesi', 'INI_AP2_BUTTON', { pressInput: 'AIRLINER_FCU_SEL_AP2' }),
  b.press('fcu.athr', FCU, 'A/THR button', 'A/THR düğmesi', 'AP8_BUTTON', { pressInput: 'AIRLINER_FCU_SEL_ATHR' }),
  b.derived('fcu.ap1Engaged', FCU, 'AP 1 engaged', 'AP 1 devrede', 'ini_ap1_on', 'INI_AP1_BUTTON', { evidence: 'verified' }),
  b.derived('fcu.ap2Engaged', FCU, 'AP 2 engaged', 'AP 2 devrede', 'ini_ap2_on', 'INI_AP2_BUTTON', { evidence: 'verified' }),
  // Uçak kurulu ve etkin durumları ayrı değişkenlerde, biri 1 iken öteki 0 tutar. Yalnızca birine bakmak etkin A/THR'yi kapalı sanıp düğmeye yeniden bastırırdı.
  { ...b.derived('fcu.athrEngaged', FCU, 'A/THR armed or active', 'A/THR kurulu veya etkin', 'ini_autothrottle_armed', 'AP8_BUTTON', { evidence: 'verified' }),
    read: { from: 'var', name: 'L:ini_autothrottle_armed', unit: 'number', also: 'L:ini_at_on' } },
  b.derived('fcu.locArmed', FCU, 'LOC armed', 'LOC kurulu', 'ini_localizer_button', 'AP6_BUTTON', { evidence: 'verified' }),
  b.derived('fcu.approachArmed', FCU, 'APPR armed', 'APPR kurulu', 'ini_approach_button', 'AP7_BUTTON', { evidence: 'verified' }),
];

const side = (key: 'cpt' | 'fo'): ControlDef[] => {
  const captain = key === 'cpt';
  const n = captain ? 1 : 2;
  const upper = key.toUpperCase();
  const capt = captain ? 'capt' : 'fo';
  const [en, tr] = captain ? ['Captain', 'Kaptan'] : ['First officer', 'Yardımcı pilot'];
  return [
    b.button(`efis.${key}.ls`, EFIS, `${en} LS`, `${tr} LS`, captain ? 'ini_ls_captain' : 'ini_ls_fo'),
    ...(['CSTR', 'ARPT', 'VOR', 'NDB', 'FIXES'] as const).map((f) =>
      b.press(`efis.${key}.${f.toLowerCase()}`, EFIS, `${en} ${f === 'FIXES' ? 'WPT' : f}`, `${tr} ${f === 'FIXES' ? 'WPT' : f}`, `INI_EFIS_${upper}_${f}_BUTTON`, {
        pressInput: `AIRLINER_ND_SEL_${f === 'FIXES' ? 'WPT' : f}_${upper}`,
      })),
    b.selector(`efis.${key}.mode`, EFIS, `${en} ND mode`, `${tr} ND modu`, `AIRLINER_ND_MAP_MODE_${upper}`, `ini_map_mode_${capt}_switch`),
    b.selector(`efis.${key}.range`, EFIS, `${en} ND range`, `${tr} ND menzili`, `AIRLINER_ND_MAP_RANGE_${upper}`, `ini_map_range_${capt}_switch`),
    b.selector(`efis.${key}.nav1`, EFIS, `${en} ADF/VOR 1`, `${tr} ADF/VOR 1`, `AIRLINER_ND_VOR_1_${upper}`, `ini_vor_adf1_${capt}_state`),
    b.selector(`efis.${key}.nav2`, EFIS, `${en} ADF/VOR 2`, `${tr} ADF/VOR 2`, `AIRLINER_ND_VOR_2_${upper}`, `ini_vor_adf2_${capt}_state`),
    b.button(`efis.${key}.baroUnit`, EFIS, `${en} baro unit`, `${tr} baro birimi`, `xmlvar_baro_selector_hpa_${n}`),
    b.simvar(`efis.${key}.baro`, EFIS, `${en} baro setting`, `${tr} baro ayarı`, 'state', `KOHLSMAN SETTING MB:${n}`, 'millibars', { to: 'event', name: 'KOHLSMAN_SET', encode: 'kohlsman', index: n },
      { epsilon: 0.15, gate: { name: `L:xmlvar_baro${n}_mode`, equals: 0 }, evidence: 'verified' }),
    b.press(`efis.${key}.baroPull`, EFIS, `${en} baro pull (STD)`, `${tr} baro çekme (STD)`, `INI_${n}_ALTIMETER_PULL_COMMAND`, { pressInput: `INSTRUMENT_QNH_${upper}_PULL` }),
    b.press(`efis.${key}.chrono`, EFIS, `${en} chrono`, `${tr} kronometre`, `INI_${upper}_CHRONO_BUTTON`, { pressInput: `AIRLINER_CHRONO_${upper}` }),
    b.button(`efis.${key}.terrain`, EFIS, `${en} TERR ON ND`, `${tr} TERR ON ND`, `ini_terr_on_${capt}`),
    b.button(`efis.${key}.dmc`, EFIS, `${en} display source`, `${tr} ekran kaynağı`, captain ? 'ini_efis_dmc_norm_state' : 'ini_efis_dmc_norm_state_fo'),
    b.press(`efis.${key}.baroPush`, EFIS, `${en} baro push`, `${tr} baro basma`, `INI_${n}_ALTIMETER_PUSH_COMMAND`, { pressInput: `INSTRUMENT_QNH_${upper}_PUSH` }),
  ];
};

const ecamKey = (id: string, key: string, input: string): ControlDef =>
  b.press(`ecam.${id}`, ECAM, `ECAM ${id.toUpperCase()}`, `ECAM ${id.toUpperCase()}`, `PUSH_ECAM_${key}`, { pressInput: input });
const ecam: ControlDef[] = [
  ecamKey('eng', 'ENG', 'INSTRUMENT_ECAM_CP_SEL_ENG'), ecamKey('bleed', 'BLEED', 'INSTRUMENT_ECAM_CP_SEL_BLEED'),
  ecamKey('press', 'PRESS', 'INSTRUMENT_ECAM_CP_SEL_PRESS'), ecamKey('elec', 'ELEC_AC', 'INSTRUMENT_ECAM_CP_SEL_ELEC'),
  ecamKey('hyd', 'HYD', 'INSTRUMENT_ECAM_CP_SEL_HYD'), ecamKey('fuel', 'FUEL', 'INSTRUMENT_ECAM_CP_SEL_FUEL'),
  ecamKey('cond', 'COND', 'INSTRUMENT_ECAM_CP_SEL_COND'), ecamKey('door', 'DOOR', 'INSTRUMENT_ECAM_CP_SEL_DOOR'),
  ecamKey('wheel', 'WHEEL', 'INSTRUMENT_ECAM_CP_SEL_WHEEL'), ecamKey('fctl', 'FCTL', 'INSTRUMENT_ECAM_CP_SEL_FCTL'),
  ecamKey('sts', 'STS', 'AIRLINER_ECAM_CP_SEL_STS'), ecamKey('rcl', 'RCL', 'INSTRUMENT_ECAM_CP_SEL_RCL'),
  ecamKey('all', 'ALL', 'INSTRUMENT_ECAM_CP_SEL_ALL'), ecamKey('toConfig', 'TOCONFIG', 'INSTRUMENT_ECAM_CP_SEL_TO_CONFIG'),
  ecamKey('clr', 'CLR', 'AIRLINER_ECAM_CP_SEL_CLR_L'),
  b.press('warn.caution', ECAM, 'Master caution', 'Master caution', 'INI_MASTER_CAUTION_COMMAND', { pressInput: 'AIRLINER_MASTER_CAUT_CPT' }),
  b.press('warn.warning', ECAM, 'Master warning', 'Master warning', 'INI_MASTER_WARNING_COMMAND', { pressInput: 'AIRLINER_MASTER_WARN_CPT' }),
  b.selector('switching.attHdg', ECAM, 'ATT HDG switching', 'ATT HDG geçiş', 'AIRLINER_SWP_ATT_HDG', 'ini_att_hdg_state'),
  b.selector('switching.airData', ECAM, 'Air data switching', 'Air data geçiş', 'AIRLINER_SWP_AIR_DATA', 'ini_air_data_state'),
  b.selector('switching.eisDmc', ECAM, 'EIS DMC switching', 'EIS DMC geçiş', 'AIRLINER_SWP_EIS_DMC', 'ini_swp_eis_dmc'),
  b.selector('switching.ecamNd', ECAM, 'ECAM/ND transfer', 'ECAM/ND geçiş', 'AIRLINER_SWP_ECAM_ND_XFR', 'ini_swp_ecam_nd_xfr'),
];

const radio: ControlDef[] = [
  ...[1, 2, 3].flatMap((n) => [
    b.simvar(`com${n}.active`, RADIO, `COM ${n} active`, `COM ${n} aktif`, 'state', `COM ACTIVE FREQUENCY:${n}`, 'MHz', { to: 'event', name: n === 1 ? 'COM_RADIO_SET_HZ' : `COM${n}_RADIO_SET_HZ`, encode: 'hertz' }, { epsilon: 0.0015, evidence: 'verified' }),
    b.simvar(`com${n}.standby`, RADIO, `COM ${n} standby`, `COM ${n} yedek`, 'state', `COM STANDBY FREQUENCY:${n}`, 'MHz', { to: 'event', name: n === 1 ? 'COM_STBY_RADIO_SET_HZ' : `COM${n}_STBY_RADIO_SET_HZ`, encode: 'hertz' }, { epsilon: 0.0015, evidence: 'verified' }),
  ]),
  b.simvar('xpdr.code', RADIO, 'Transponder code', 'Transponder kodu', 'state', 'TRANSPONDER CODE:1', 'number', { to: 'event', name: 'XPNDR_SET', encode: 'bcd16' }, { epsilon: 0.5, evidence: 'verified' }),
  b.selector('xpdr.tcasMode', RADIO, 'TCAS mode', 'TCAS modu', 'AIRLINER_TCAS_STBY', 'ini_tcas_mode_pedestal'),
  b.selector('xpdr.mode', RADIO, 'Transponder mode', 'Transponder modu', 'AIRLINER_TCAS_MODE', 'ini_tcas_stby_state'),
  b.selector('xpdr.traffic', RADIO, 'TCAS traffic range', 'TCAS trafik aralığı', 'AIRLINER_TCAS_ABV', 'ini_tcas_mode'),
  b.selector('xpdr.system', RADIO, 'ATC system 1/2', 'ATC sistemi 1/2', 'INSTRUMENT_TCAS_ATC_SYS_IE_ID', 'ini_tcas_atc_state'),
  b.inputState('xpdr.altReporting', RADIO, 'Altitude reporting', 'İrtifa bildirimi', 'INSTRUMENT_TCAS_ALT_RPTG_IE_ID'),
  b.selector('wxr.system', RADIO, 'Weather radar system', 'Hava radarı sistemi', 'AIRLINER_WER_SWITCH_PWS', 'ini_wx_sys_switch'),
  b.selector('wxr.gain', RADIO, 'Weather radar gain', 'Hava radarı kazancı', 'AIRLINER_WXR_GAIN', 'ini_wxr_gain', { epsilon: 0.05 }),
  b.button('wxr.modeCpt', RADIO, 'Captain weather radar mode', 'Kaptan hava radarı modu', 'a320_wxr_mode_cpt'),
  b.button('wxr.modeFo', RADIO, 'First officer weather radar mode', 'Yardımcı pilot hava radarı modu', 'a320_wxr_mode_fo'),
  b.button('wxr.turbulence', RADIO, 'Weather radar TURB', 'Hava radarı TURB', 'a320_wxr_sel_turb'),
  b.button('wxr.hazard', RADIO, 'Weather radar HZD', 'Hava radarı HZD', 'a320_wxr_sel_hzd'),
  ...([['Cpt', 'Captain', 'Kaptan', 1], ['Fo', 'First officer', 'Yardımcı pilot', 2]] as const).flatMap(([key, en, tr, n]) => [
    b.button(`rmp${n}.power`, RADIO, `${en} RMP power`, `${tr} RMP güç`, `ini_rmp${n}_state`),
    b.button(`rmp${n}.selected`, RADIO, `${en} RMP selected radio`, `${tr} RMP seçili telsiz`, `ini_selected_radio_${key.toLowerCase()}`),
    ...(['NAV', 'VOR', 'LS', 'ADF'] as const).map((k) => b.press(`rmp${n}.${k.toLowerCase()}`, RADIO, `${en} RMP ${k}`, `${tr} RMP ${k}`, `INI_COMM_${k}_${key.toUpperCase()}_COMMAND`)),
  ]),
];

/** Yerleşik ATC penceresinde klavyeden seçilen satırlar. Fareyle yapılan seçimler simülatör tarafından bildirilmez. */
const atc: ControlDef[] = Array.from({ length: 10 }, (_, n) => b.eventPress(`atc.menu${n}`, ATC, `ATC window reply ${n}`, `ATC penceresi yanıtı ${n}`, `ATC_MENU_${n}`));

const misc: ControlDef[] = [
  b.button('gpws.terrain', MISC, 'GPWS TERR', 'GPWS TERR', 'ini_gpws_terr_state'),
  b.button('gpws.system', MISC, 'GPWS SYS', 'GPWS SYS', 'ini_gpws_sys_state'),
  b.button('gpws.glideslope', MISC, 'GPWS G/S mode', 'GPWS G/S modu', 'ini_gpws_gs_state'),
  b.button('gpws.flap', MISC, 'GPWS LDG FLAP 3', 'GPWS LDG FLAP 3', 'ini_gpws_flap_state'),
  b.button('misc.crewOxygen', MISC, 'Crew oxygen supply', 'Mürettebat oksijeni', 'ini_crew_supply'),
  b.button('misc.recorder', MISC, 'Recorder ground control', 'Kayıt cihazı ground control', 'ini_gnd_ctl'),
  b.button('misc.landRecovery', MISC, 'LAND RECOVERY', 'LAND RECOVERY', 'ini_land_recovery'),
  b.button('misc.cockpitDoor', MISC, 'Cockpit door', 'Kokpit kapısı', 'ini_cockpitdoor'),
  b.button('misc.doorVideo', MISC, 'Cockpit door video', 'Kokpit kapı kamerası', 'ini_ckpt_door_video'),
  b.button('misc.isisLs', MISC, 'ISIS LS', 'ISIS LS', 'ini_isis_ls_active'),
  b.button('misc.paxSystem', MISC, 'Passenger system', 'Yolcu sistemi', 'ini_pax_sys_state'),
  b.button('misc.ifec', MISC, 'In-flight entertainment', 'Uçak içi eğlence', 'ini_ifec_state'),
  b.button('misc.fadec1Ground', MISC, 'FADEC 1 ground power', 'FADEC 1 yer gücü', 'ini_fadec1_gnd_power_state'),
  b.button('misc.fadec2Ground', MISC, 'FADEC 2 ground power', 'FADEC 2 yer gücü', 'ini_fadec2_gnd_power_state'),
  b.button('misc.evacSelector', MISC, 'Evacuation selector', 'Tahliye seçici', 'ini_evac_selector_switch'),
  b.button('misc.rmi1', MISC, 'DDRMI selector 1', 'DDRMI seçici 1', 'ini_vor_adf1_rmi_state'),
  b.button('misc.rmi2', MISC, 'DDRMI selector 2', 'DDRMI seçici 2', 'ini_vor_adf2_rmi_state'),
  b.press('misc.atcMessage', MISC, 'ATC MSG acknowledge', 'ATC MSG onayı', 'INI_ATC_MSG_CMD', { pressInput: 'AIRLINER_ANN_ATC_MSG_CPT' }),
  b.button('clock.run', MISC, 'Clock RUN selector', 'Saat RUN seçici', 'ini_clock_run_state'),
  b.button('clock.source', MISC, 'Clock time source', 'Saat zaman kaynağı', 'ini_clock_gps_state'),
  b.press('clock.chrono', MISC, 'Clock CHR', 'Saat CHR', 'INI_CHR_START_COMMAND', { pressInput: 'AIRLINER_CHRONO_CHR' }),
  b.press('clock.reset', MISC, 'Clock RST', 'Saat RST', 'INI_CHR_RESET_COMMAND', { pressInput: 'AIRLINER_CHRONO_RST' }),
  b.press('call.all', MISC, 'Cabin call ALL', 'Kabin çağrı ALL', 'INI_CALL_ALL_BUTTON', { pressInput: 'INSTRUMENT_CALLS_ALL' }),
  b.press('call.fwd', MISC, 'Cabin call FWD', 'Kabin çağrı FWD', 'INI_CALL_FWD_BUTTON', { pressInput: 'INSTRUMENT_CALLS_FWD' }),
  b.button('misc.doorLock', MISC, 'Cockpit door lock', 'Kokpit kapı kilidi', 'ini_cockpit_door_lock_switch'),
  ...(['eng1', 'eng2', 'apu'] as const).map((k) => b.button(`fire.${k}`, FIRE, `Fire handle ${k.toUpperCase()}`, `Yangın kolu ${k.toUpperCase()}`, `ini_fire_handle_${k}`, { note: 'Kol çekilince motor veya APU gerçekten durur; kolu geri itmek yeniden çalıştırmaz.' })),
];

const MCDU_KEYS = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'SLASH', 'SPACE', 'OVERFLY', 'CLR', 'DECIMAL', 'PLUS',
  ...[1, 2, 3, 4, 5, 6].flatMap((n) => [`LSK${n}L`, `LSK${n}R`]),
  'DIR', 'PROG', 'PERF', 'INIT', 'DATA', 'FPLAN', 'RADNAV', 'FUEL', 'SEC', 'ATC', 'MENU', 'AIRPORT', 'PREV', 'NEXT', 'UARROW', 'DOWN',
];
const mcdu = [1, 2].flatMap((unit) => [
  ...MCDU_KEYS.map((key) => b.key(`mcdu${unit}.${key}`, `mcdu${unit}`, `MCDU ${unit} ${key}`, `MCDU ${unit} ${key}`, `INI_MCDU${unit}_${key}`, { lane: `mcdu${unit}` })),
  // Kaptan ve yardımcı pilotun üniteleri ayrı şeritlerdir; her pilot kendi ünitesinde bağımsız çalışır.
  b.button(`mcdu${unit}.page`, `mcdu${unit}`, `MCDU ${unit} page`, `MCDU ${unit} sayfası`, `ini_fmc_page${unit}`, { lane: `mcdu${unit}` }),
]);

const NO_WRITE = { en: 'The aircraft reacts to neither the cockpit event nor a known variable.', tr: 'Uçak ne kokpit eventine ne de bilinen bir değişkene tepki veriyor.' };
const PERSONAL = { en: 'Personal setting; intentionally not shared.', tr: 'Kişisel ayar; bilinçli olarak paylaşılmaz.' };

/** iniBuilds A320neo V2 (MSFS 2024 varsayılan uçağı). FlyByWire A32NX farklı bir değişken kümesi kullanır. */
export const a320neoV2: AircraftProfile = {
  id: 'inibuilds-a320neo-v2',
  name: 'iniBuilds A320neo V2',
  autothrust: { active: 'L:ini_at_on', control: 'fcu.athrEngaged' },
  matches: (title, model) => /a320\s*neo\s*v2/i.test(title) || (/AC_MODEL_A20N/i.test(model) && /a320/i.test(title) && !/flybywire|fbw|a32nx/i.test(title)),
  // Sıra önemlidir: ilk eşitlemede güç kaynakları onlara bağlı sistemlerden önce uygulanır.
  controls: [
    ...ground, ...tablet, ...electrical, ...apu, ...adirs, ...fuel, ...hydraulics, ...air, ...antiIce, ...lights, ...flightControls, ...engine, ...gearAndBrakes,
    ...side('cpt'), ...side('fo'), ...fcu, ...ecam, ...radio, ...atc, ...misc, ...mcdu,
  ],
  unsupported: [
    { group: RADIO, label: { en: 'Audio panel volumes and selections', tr: 'Ses paneli seviye ve seçimleri' }, reason: PERSONAL },
    { group: LIGHT, label: { en: 'Display and panel brightness', tr: 'Ekran ve panel parlaklığı' }, reason: PERSONAL },
    { group: ELEC, label: { en: 'IDG disconnect, emergency generator test, RAT', tr: 'IDG ayırma, acil jeneratör testi, RAT' }, reason: { en: 'Irreversible; not automated.', tr: 'Geri alınamaz; otomatik uygulanmaz.' } },
    { group: FIRE, label: { en: 'Extinguisher agents and evacuation command', tr: 'Söndürücü tüpleri ve tahliye komutu' }, reason: { en: 'Irreversible; not automated.', tr: 'Geri alınamaz; otomatik uygulanmaz.' } },
    { group: TABLET, label: { en: 'Tablet pages, power button, text fields and brightness', tr: 'Tablet sayfaları, güç düğmesi, metin alanları ve parlaklığı' }, reason: { en: 'The tablet does not expose them; values it writes to the aircraft are shared.', tr: 'Tablet bunları dışarıya açmıyor; uçağa yazdığı değerler paylaşılır.' } },
    { group: MISC, label: { en: 'Tray tables, armrests and seat movement', tr: 'Tepsiler, kolçaklar ve koltuk hareketi' }, reason: { en: 'The aircraft moves them visually but exposes no variable or working event.', tr: 'Uçak bunları yalnızca görsel olarak oynatıyor; değişken veya çalışan bir event sunmuyor.' } },
    { group: ATC, label: { en: 'Built-in ATC messages and mouse replies', tr: 'Yerleşik ATC mesajları ve fareyle verilen yanıtlar' }, reason: { en: 'The simulator does not expose message texts or mouse choices.', tr: 'Simülatör mesaj metinlerini ve fare seçimlerini dışarıya açmıyor.' } },
    { group: MISC, label: { en: 'DCDU keys', tr: 'DCDU tuşları' }, reason: NO_WRITE },
  ],
};
