# Uçak desteği

## Airbus A320neo V2 (iniBuilds, MSFS 2024)

Uçak, SimConnect'in bildirdiği `ATCCOM.AC_MODEL_A20N.0.text` modeli ve başlığından tanınır. Denemeler simülatör sürümü 12.2.282174 üzerinde yapıldı. Kontrollerin çoğu park hâlindeyken; A/THR, LOC, iniş takımı, kabin basınç modu, yangın kolları ve gaz kolları havada denendi. Hız freni, spoiler kurma, autobrake, flap ve 1.1 ile eklenen kontroller motorlar çalışır ve hidrolik basınç varken denendi. 1.2 ile eklenen yer ekipmanı, kapı, yük, yakıt yükleme ve tablet ayarları motorlar kapalıyken yerde denendi.

- **Okuma ve yazma:** Gerçek uçağa yazıldı; değer yerine oturdu veya uçak komutu işledi. Düğmelerin uçuştaki sonucu bununla kanıtlanmış olmaz. 431 kontrolün hepsi canlı oturumda iki yönde denendi.
- **Yalnızca okuma:** Değer okunuyor, yazma denenmedi.
- **Denenmedi:** Uçağın değişken listesinde var; güvenlik veya uçuş koşulu nedeniyle denenmedi ya da tepkisi görülemedi.
- **Yazma başarısız:** Bilinen bütün yollar denendi, uçak uygulamadı. Bu kontroller iki tarafta elle ayarlanmalı.

Tablo `node tools/aircraft-table.mjs` ile profilden üretilir.

<!-- tablo -->
Toplam 431 kontrol: 431 okuma ve yazma denendi, 0 yalnızca okuma denendi, 0 denenmedi, 0 yazma başarısız.

### ground

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Tekerlek takozları | `COVER ON:0` | `COVER ON:0` | Konum | Okuma ve yazma |
| Motor kapakları | `COVER ON:1` | `COVER ON:1` | Konum | Okuma ve yazma |
| Pitot kılıfları | `COVER ON:2` | `COVER ON:2` | Konum | Okuma ve yazma |
| Yer güç ünitesi (GPU) | `L:ini_gpu_avail` | `L:ini_gpu_avail` | Konum | Okuma ve yazma |
| Kapı 1L | `INTERACTIVE POINT GOAL:0` | `INTERACTIVE POINT GOAL:0` | Konum | Okuma ve yazma |
| Ana kapı 2 | `INTERACTIVE POINT GOAL:1` | `INTERACTIVE POINT GOAL:1` | Konum | Okuma ve yazma |
| Ana kapı 3 | `INTERACTIVE POINT GOAL:2` | `INTERACTIVE POINT GOAL:2` | Konum | Okuma ve yazma |
| Ana kapı 4 | `INTERACTIVE POINT GOAL:3` | `INTERACTIVE POINT GOAL:3` | Konum | Okuma ve yazma |
| Kanat üstü çıkış 1 | `INTERACTIVE POINT GOAL:4` | `INTERACTIVE POINT GOAL:4` | Konum | Okuma ve yazma |
| Kanat üstü çıkış 2 | `INTERACTIVE POINT GOAL:5` | `INTERACTIVE POINT GOAL:5` | Konum | Okuma ve yazma |
| Kargo kapısı 1 | `INTERACTIVE POINT GOAL:6` | `INTERACTIVE POINT GOAL:6` | Konum | Okuma ve yazma |
| Kargo kapısı 2 | `INTERACTIVE POINT GOAL:7` | `INTERACTIVE POINT GOAL:7` | Konum | Okuma ve yazma |

### tablet

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Business yolcu yükü | `L:ini_pax_bussiness` | `L:ini_pax_bussiness` | Konum | Okuma ve yazma |
| Ekonomi yolcu yükü 1 | `L:ini_pax_economy_1` | `L:ini_pax_economy_1` | Konum | Okuma ve yazma |
| Ekonomi yolcu yükü 2 | `L:ini_pax_economy_2` | `L:ini_pax_economy_2` | Konum | Okuma ve yazma |
| IRS hizalama süresi | `L:ini_irs_alignment_time` | `L:ini_irs_alignment_time` | Konum | Okuma ve yazma |
| Hızlanma irtifası | `L:ini_accel_height_options` | `L:ini_accel_height_options` | Konum | Okuma ve yazma |
| Bağlı göstergeler | `L:ini_linked_instruments` | `L:ini_linked_instruments` | Konum | Okuma ve yazma |
| Dümenle burun tekeri | `L:ini_nsw_setting` | `L:ini_nsw_setting` | Konum | Okuma ve yazma |
| Otomatik tiller ayırma | `L:inib_auto_tiller_disconnect` | `L:inib_auto_tiller_disconnect` | Konum | Okuma ve yazma |
| Ağırlık birimi | `L:ini_is_metric` | `L:ini_is_metric` | Konum | Okuma ve yazma |
| Kabin ışığı | `L:ini_potentiometer_92` | `L:ini_potentiometer_92` | Konum | Okuma ve yazma |
| Tablet V1 | `L:fmgs_v1_perf` | `L:fmgs_v1_perf` | Konum | Okuma ve yazma |
| Tablet VR | `L:fmgs_vr_perf` | `L:fmgs_vr_perf` | Konum | Okuma ve yazma |
| Tablet V2 | `L:fmgs_v2_perf` | `L:fmgs_v2_perf` | Konum | Okuma ve yazma |
| Tablet FLEX sıcaklığı | `L:fmgs_flex_perf` | `L:fmgs_flex_perf` | Konum | Okuma ve yazma |
| Kalkış verisini FMGS'e gönderme | `L:fmgs_send_to_perf` | `L:fmgs_send_to_perf` | Konum | Okuma ve yazma |

### electrical

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Akü 1 | `L:ini_ovhd_elec_bat_1_pb_is_auto_switch` | `L:ini_ovhd_elec_bat_1_pb_is_auto_switch` | Konum | Okuma ve yazma |
| Akü 2 | `L:ini_ovhd_elec_bat_2_pb_is_auto_switch` | `L:ini_ovhd_elec_bat_2_pb_is_auto_switch` | Konum | Okuma ve yazma |
| Dış güç | `EXTERNAL POWER ON:1` | `TOGGLE_EXTERNAL_POWER` | Konum | Okuma ve yazma |
| Jeneratör 1 | `L:ini_eng1_gen_on` | `L:ini_eng1_gen_on` | Konum | Okuma ve yazma |
| Jeneratör 2 | `L:ini_eng2_gen_on` | `L:ini_eng2_gen_on` | Konum | Okuma ve yazma |
| APU jeneratörü | `L:ini_apu_gen_on` | `L:ini_apu_gen_on` | Konum | Okuma ve yazma |
| Bus tie | `L:ini_bus_tie` | `L:ini_bus_tie` | Konum | Okuma ve yazma |
| AC ESS feed | `L:ini_ac_ess_feed` | `L:ini_ac_ess_feed` | Konum | Okuma ve yazma |
| Commercial | `L:ini_commercial_on` | `L:ini_commercial_on` | Konum | Okuma ve yazma |
| Galley ve kabin | `L:ini_galley_shed` | `L:ini_galley_shed` | Konum | Okuma ve yazma |

### apu

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| APU ana anahtarı | `L:ini_apu_master_switch` | `L:ini_apu_master_switch` | Konum | Okuma ve yazma |
| APU start | `L:ini_apu_start_button` | `L:ini_apu_start_button` | Konum | Okuma ve yazma |
| APU bleed | `L:ini_apu_bleed_button` | `L:ini_apu_bleed_button` | Konum | Okuma ve yazma |

### adirs

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| IR 1 mod seçici | `L:ini_irs1_state` | `InputEvent AIRLINER_ADIRS_1` | Konum | Okuma ve yazma |
| ADR 1 | `L:ini_adr1_button` | `L:ini_adr1_button` | Konum | Okuma ve yazma |
| IR 2 mod seçici | `L:ini_irs2_state` | `InputEvent AIRLINER_ADIRS_2` | Konum | Okuma ve yazma |
| ADR 2 | `L:ini_adr2_button` | `L:ini_adr2_button` | Konum | Okuma ve yazma |
| IR 3 mod seçici | `L:ini_irs3_state` | `InputEvent AIRLINER_ADIRS_3` | Konum | Okuma ve yazma |
| ADR 3 | `L:ini_adr3_button` | `L:ini_adr3_button` | Konum | Okuma ve yazma |

### fuel

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Sol tank pompa 1 | `L:ini_inner_tank_left` | `L:ini_inner_tank_left` | Konum | Okuma ve yazma |
| Sol tank pompa 2 | `L:ini_outer_tank_left` | `L:ini_outer_tank_left` | Konum | Okuma ve yazma |
| Sağ tank pompa 1 | `L:ini_inner_tank_right` | `L:ini_inner_tank_right` | Konum | Okuma ve yazma |
| Sağ tank pompa 2 | `L:ini_outer_tank_right` | `L:ini_outer_tank_right` | Konum | Okuma ve yazma |
| Orta tank pompa 1 | `L:ini_center_tank_left` | `L:ini_center_tank_left` | Konum | Okuma ve yazma |
| Orta tank pompa 2 | `L:ini_center_tank_right` | `L:ini_center_tank_right` | Konum | Okuma ve yazma |
| Crossfeed | `L:ini_xfeed_transfer_on` | `L:ini_xfeed_transfer_on` | Konum | Okuma ve yazma |
| Orta tank modu | `L:ini_center_tank_fuel_xfr` | `L:ini_center_tank_fuel_xfr` | Konum | Okuma ve yazma |
| Yakıt yükleme center | `FUEL TANK CENTER QUANTITY` | `FUEL TANK CENTER QUANTITY` | Konum | Okuma ve yazma |
| Yakıt miktarı center | `FUEL TANK CENTER QUANTITY` | `FUEL TANK CENTER QUANTITY` | Uçuran pilottan izlenir | Okuma ve yazma |
| Yakıt yükleme left main | `FUEL TANK LEFT MAIN QUANTITY` | `FUEL TANK LEFT MAIN QUANTITY` | Konum | Okuma ve yazma |
| Yakıt miktarı left main | `FUEL TANK LEFT MAIN QUANTITY` | `FUEL TANK LEFT MAIN QUANTITY` | Uçuran pilottan izlenir | Okuma ve yazma |
| Yakıt yükleme right main | `FUEL TANK RIGHT MAIN QUANTITY` | `FUEL TANK RIGHT MAIN QUANTITY` | Konum | Okuma ve yazma |
| Yakıt miktarı right main | `FUEL TANK RIGHT MAIN QUANTITY` | `FUEL TANK RIGHT MAIN QUANTITY` | Uçuran pilottan izlenir | Okuma ve yazma |
| Yakıt yükleme left aux | `FUEL TANK LEFT AUX QUANTITY` | `FUEL TANK LEFT AUX QUANTITY` | Konum | Okuma ve yazma |
| Yakıt miktarı left aux | `FUEL TANK LEFT AUX QUANTITY` | `FUEL TANK LEFT AUX QUANTITY` | Uçuran pilottan izlenir | Okuma ve yazma |
| Yakıt yükleme right aux | `FUEL TANK RIGHT AUX QUANTITY` | `FUEL TANK RIGHT AUX QUANTITY` | Konum | Okuma ve yazma |
| Yakıt miktarı right aux | `FUEL TANK RIGHT AUX QUANTITY` | `FUEL TANK RIGHT AUX QUANTITY` | Uçuran pilottan izlenir | Okuma ve yazma |

### hydraulics

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Motor 1 pompası (yeşil) | `L:ini_eng1_green_pump_on` | `L:ini_eng1_green_pump_on` | Konum | Okuma ve yazma |
| Motor 2 pompası (sarı) | `L:ini_eng2_yellow_pump_on` | `L:ini_eng2_yellow_pump_on` | Konum | Okuma ve yazma |
| Mavi elektrik pompası | `L:ini_eng1_blue_pump_on` | `L:ini_eng1_blue_pump_on` | Konum | Okuma ve yazma |
| Sarı elektrik pompası | `L:ini_eng2_yellow_elec_pump_pb` | `L:ini_eng2_yellow_elec_pump_pb` | Konum | Okuma ve yazma |
| PTU | `L:ini_hyd_ptu1_state` | `L:ini_hyd_ptu1_state` | Konum | Okuma ve yazma |

### air

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Pack 1 | `L:ini_pack1_button` | `L:ini_pack1_button` | Konum | Okuma ve yazma |
| Pack 2 | `L:ini_pack2_button` | `L:ini_pack2_button` | Konum | Okuma ve yazma |
| Motor 1 bleed | `L:ini_engine1_bleed` | `L:ini_engine1_bleed` | Konum | Okuma ve yazma |
| Motor 2 bleed | `L:ini_engine2_bleed` | `L:ini_engine2_bleed` | Konum | Okuma ve yazma |
| Crossbleed seçici | `L:ini_xbleed_mode` | `InputEvent AIRLINER_AC_XBLEED` | Konum | Okuma ve yazma |
| Pack flow | `InputEvent AIRLINER_AC_PACK_FLOW` | `InputEvent AIRLINER_AC_PACK_FLOW` | Konum | Okuma ve yazma |
| Ram air | `L:ini_ram_air_on` | `L:ini_ram_air_on` | Konum | Okuma ve yazma |
| Kokpit sıcaklığı | `L:ini_aircond_lvl_1` | `InputEvent AIRLINER_AIR_COND_1` | Konum | Okuma ve yazma |
| Ön kabin sıcaklığı | `L:ini_aircond_lvl_2` | `InputEvent AIRLINER_AIR_COND_2` | Konum | Okuma ve yazma |
| Arka kabin sıcaklığı | `L:ini_aircond_lvl_3` | `InputEvent AIRLINER_AIR_COND_3` | Konum | Okuma ve yazma |
| İniş yüksekliği | `L:ini_ldg_elev_knob` | `InputEvent AIRLINER_PRESS_LDG_ELEV` | Konum | Okuma ve yazma |
| Sıcak hava | `L:ini_hot_air_supply1_on` | `L:ini_hot_air_supply1_on` | Konum | Okuma ve yazma |
| Arka kargo sıcak hava | `L:ini_bulk_hot_air_state` | `L:ini_bulk_hot_air_state` | Konum | Okuma ve yazma |
| Arka kargo izolasyon vanası | `L:ini_bulk_isol_valve` | `L:ini_bulk_isol_valve` | Konum | Okuma ve yazma |
| Arka kargo sıcaklığı | `L:ini_aircond_lvl_4` | `L:ini_aircond_lvl_4` | Konum | Okuma ve yazma |
| Kabin basınç modu | `L:ini_cabin_man_press` | `L:INI_CABIN_MAN_PRESS_BUTTON` | Konum | Okuma ve yazma |
| Elle kabin V/S | `L:ini_man_vs_control_switch` | `L:ini_man_vs_control_switch` | Konum | Okuma ve yazma |
| Ditching | `L:ini_ditching_state` | `L:ini_ditching_state` | Konum | Okuma ve yazma |
| Aviyonik üfleyici | `L:ini_vent_blower_state` | `L:ini_vent_blower_state` | Konum | Okuma ve yazma |
| Aviyonik emiş | `L:ini_cabin_extract_valve_button` | `L:ini_cabin_extract_valve_button` | Konum | Okuma ve yazma |
| Kabin fanları | `L:ini_cabin_fans_button` | `L:ini_cabin_fans_button` | Konum | Okuma ve yazma |

### antiIce

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Kanat buz önleme | `L:ini_wing_anti_ice` | `L:ini_wing_anti_ice` | Konum | Okuma ve yazma |
| Motor 1 buz önleme | `L:ini_eng1_anti_ice` | `L:ini_eng1_anti_ice` | Konum | Okuma ve yazma |
| Motor 2 buz önleme | `L:ini_eng2_anti_ice` | `L:ini_eng2_anti_ice` | Konum | Okuma ve yazma |
| Prob ve cam ısıtma | `L:ini_probe_heat` | `L:ini_probe_heat` | Konum | Okuma ve yazma |
| Kaptan sileceği | `L:cpt_wiper_switch` | `InputEvent AIRLINER_WIPER_CPT` | Konum | Okuma ve yazma |
| Yardımcı pilot sileceği | `L:fo_wiper_switch` | `InputEvent AIRLINER_WIPER_FO` | Konum | Okuma ve yazma |

### lights

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Strobe | `L:ini_strobe_light_switch` | `InputEvent AIRLINER_LT_STROBE` | Konum | Okuma ve yazma |
| Beacon | `L:ini_beacon_light_switch` | `InputEvent INSTRUMENT_LT_BEACON_IE_ID` | Konum | Okuma ve yazma |
| Kanat | `L:ini_wing_light_switch` | `InputEvent INSTRUMENT_LT_WING_IE_ID` | Konum | Okuma ve yazma |
| Nav ve logo | `L:ini_logo_light_switch` | `InputEvent AIRLINER_LT_NAVLOGO` | Konum | Okuma ve yazma |
| Pist çıkış | `L:ini_turnoff_light_switch` | `InputEvent INSTRUMENT_LT_RWYTURN_IE_ID` | Konum | Okuma ve yazma |
| Sol iniş ışığı | `L:a320_landing_light_switch_left` | `InputEvent AIRLINER_LT_LDG_L` | Konum | Okuma ve yazma |
| Sağ iniş ışığı | `L:a320_landing_light_switch_right` | `InputEvent AIRLINER_LT_LDG_R` | Konum | Okuma ve yazma |
| Burun | `L:ini_taxi_light_switch` | `InputEvent AIRLINER_LT_TAXI` | Konum | Okuma ve yazma |
| Tavan | `L:ini_dome_light_switch` | `InputEvent AIRLINER_LT_DOME` | Konum | Okuma ve yazma |
| İkaz ışıkları | `L:ini_annlt_switch` | `InputEvent AIRLINER_LT_ANN` | Konum | Okuma ve yazma |
| Yedek pusula | `L:ini_standby_compass_switch` | `InputEvent INSTRUMENT_LT_STBYCOMPASS_IE_ID` | Konum | Okuma ve yazma |
| Kemer ikazı | `L:ini_seatbelts_switch` | `InputEvent AIRLINER_LT_SIGN_SEATBELTS` | Konum | Okuma ve yazma |
| Sigara ikazı | `L:ini_no_smoking_switch` | `InputEvent AIRLINER_LT_SIGN_NOSMOKING` | Konum | Okuma ve yazma |
| Acil çıkış ışıkları | `L:ini_emer_exit_switch` | `L:ini_emer_exit_switch` | Konum | Okuma ve yazma |

### flightControls

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| ELAC 1 | `L:a320_elac1_status` | `L:a320_elac1_status` | Konum | Okuma ve yazma |
| ELAC 2 | `L:a320_elac2_status` | `L:a320_elac2_status` | Konum | Okuma ve yazma |
| SEC 1 | `L:a320_sec1_status` | `L:a320_sec1_status` | Konum | Okuma ve yazma |
| SEC 2 | `L:a320_sec2_status` | `L:a320_sec2_status` | Konum | Okuma ve yazma |
| SEC 3 | `L:a320_sec3_status` | `L:a320_sec3_status` | Konum | Okuma ve yazma |
| FAC 1 | `L:a320_fac1_status` | `L:a320_fac1_status` | Konum | Okuma ve yazma |
| FAC 2 | `L:a320_fac2_status` | `L:a320_fac2_status` | Konum | Okuma ve yazma |
| Flap kolu | `FLAPS HANDLE INDEX` | `InputEvent HANDLING_FLAPS` | Konum | Okuma ve yazma |
| Speed brake kolu | `L:ini_spoilers_handle_position` | `Olay SPOILERS_SET` | Konum | Okuma ve yazma |
| Yer spoiler kurulu | `L:ini_spoilers_armed` | `Olay SPOILERS_ARM_SET` | Konum | Okuma ve yazma |
| Türbülans sönümleyici | `L:ini_turb_damper_state` | `L:ini_turb_damper_state` | Konum | Okuma ve yazma |
| Tiller ayırma | `L:ini_tiller_disc` | `L:ini_tiller_disc` | Konum | Okuma ve yazma |
| Yunuslama trimi | `ELEVATOR TRIM POSITION` | `InputEvent AIRLINER_ELEVATORTRIM` | Konum | Okuma ve yazma |
| Dümen trimi | `RUDDER TRIM PCT` | `RUDDER TRIM PCT` | Uçuran pilottan izlenir | Okuma ve yazma |

### engine

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Gaz kolu 1 | `THROTTLE1_* olayları` | `Olay THROTTLE1_AXIS_SET_EX1` | Sürekli | Okuma ve yazma |
| Gaz kolu 2 | `THROTTLE2_* olayları` | `Olay THROTTLE2_AXIS_SET_EX1` | Sürekli | Okuma ve yazma |
| Ters itki | `L:ini_engine1_mode` | `THROTTLE_REVERSE_THRUST_TOGGLE` | Uçuran pilottan izlenir | Okuma ve yazma |
| Motor mod seçici | `L:ini_ignition_knob` | `InputEvent AIRLINER_ENG_MODE` | Konum | Okuma ve yazma |
| Motor master 1 | `L:ini_mixture_ratio1_handle` | `L:ini_mixture_ratio1_handle` | Konum | Okuma ve yazma |
| Motor master 2 | `L:ini_mixture_ratio2_handle` | `L:ini_mixture_ratio2_handle` | Konum | Okuma ve yazma |

### misc

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| İniş takımı kolu | `L:ini_gear_handle_status` | `Olay GEAR_DOWN / GEAR_UP` | Konum | Okuma ve yazma |
| Park freni | `BRAKE PARKING POSITION` | `Olay PARKING_BRAKE_SET` | Konum | Okuma ve yazma |
| Anti-skid ve burun tekeri | `L:ini_antiskid_switch` | `L:ini_antiskid_switch` | Konum | Okuma ve yazma |
| Fren fanı | `L:ini_brake_fan_on` | `L:ini_brake_fan_on` | Konum | Okuma ve yazma |
| Otomatik fren | `L:ini_autobrake_level` | `L:ini_autobrake_level` | Konum | Okuma ve yazma |
| GPWS TERR | `L:ini_gpws_terr_state` | `L:ini_gpws_terr_state` | Konum | Okuma ve yazma |
| GPWS SYS | `L:ini_gpws_sys_state` | `L:ini_gpws_sys_state` | Konum | Okuma ve yazma |
| GPWS G/S modu | `L:ini_gpws_gs_state` | `L:ini_gpws_gs_state` | Konum | Okuma ve yazma |
| GPWS LDG FLAP 3 | `L:ini_gpws_flap_state` | `L:ini_gpws_flap_state` | Konum | Okuma ve yazma |
| Mürettebat oksijeni | `L:ini_crew_supply` | `L:ini_crew_supply` | Konum | Okuma ve yazma |
| Kayıt cihazı ground control | `L:ini_gnd_ctl` | `L:ini_gnd_ctl` | Konum | Okuma ve yazma |
| LAND RECOVERY | `L:ini_land_recovery` | `L:ini_land_recovery` | Konum | Okuma ve yazma |
| Kokpit kapısı | `L:ini_cockpitdoor` | `L:ini_cockpitdoor` | Konum | Okuma ve yazma |
| Kokpit kapı kamerası | `L:ini_ckpt_door_video` | `L:ini_ckpt_door_video` | Konum | Okuma ve yazma |
| ISIS LS | `L:ini_isis_ls_active` | `L:ini_isis_ls_active` | Konum | Okuma ve yazma |
| Yolcu sistemi | `L:ini_pax_sys_state` | `L:ini_pax_sys_state` | Konum | Okuma ve yazma |
| Uçak içi eğlence | `L:ini_ifec_state` | `L:ini_ifec_state` | Konum | Okuma ve yazma |
| FADEC 1 yer gücü | `L:ini_fadec1_gnd_power_state` | `L:ini_fadec1_gnd_power_state` | Konum | Okuma ve yazma |
| FADEC 2 yer gücü | `L:ini_fadec2_gnd_power_state` | `L:ini_fadec2_gnd_power_state` | Konum | Okuma ve yazma |
| Tahliye seçici | `L:ini_evac_selector_switch` | `L:ini_evac_selector_switch` | Konum | Okuma ve yazma |
| DDRMI seçici 1 | `L:ini_vor_adf1_rmi_state` | `L:ini_vor_adf1_rmi_state` | Konum | Okuma ve yazma |
| DDRMI seçici 2 | `L:ini_vor_adf2_rmi_state` | `L:ini_vor_adf2_rmi_state` | Konum | Okuma ve yazma |
| ATC MSG onayı | `L:INI_ATC_MSG_CMD` | `L:INI_ATC_MSG_CMD` | Basış | Okuma ve yazma |
| Saat RUN seçici | `L:ini_clock_run_state` | `L:ini_clock_run_state` | Konum | Okuma ve yazma |
| Saat zaman kaynağı | `L:ini_clock_gps_state` | `L:ini_clock_gps_state` | Konum | Okuma ve yazma |
| Saat CHR | `L:INI_CHR_START_COMMAND` | `L:INI_CHR_START_COMMAND` | Basış | Okuma ve yazma |
| Saat RST | `L:INI_CHR_RESET_COMMAND` | `L:INI_CHR_RESET_COMMAND` | Basış | Okuma ve yazma |
| Kabin çağrı ALL | `L:INI_CALL_ALL_BUTTON` | `L:INI_CALL_ALL_BUTTON` | Basış | Okuma ve yazma |
| Kabin çağrı FWD | `L:INI_CALL_FWD_BUTTON` | `L:INI_CALL_FWD_BUTTON` | Basış | Okuma ve yazma |
| Kokpit kapı kilidi | `L:ini_cockpit_door_lock_switch` | `L:ini_cockpit_door_lock_switch` | Konum | Okuma ve yazma |

### efis

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Kaptan LS | `L:ini_ls_captain` | `L:ini_ls_captain` | Konum | Okuma ve yazma |
| Kaptan CSTR | `L:INI_EFIS_CPT_CSTR_BUTTON` | `L:INI_EFIS_CPT_CSTR_BUTTON` | Basış | Okuma ve yazma |
| Kaptan ARPT | `L:INI_EFIS_CPT_ARPT_BUTTON` | `L:INI_EFIS_CPT_ARPT_BUTTON` | Basış | Okuma ve yazma |
| Kaptan VOR | `L:INI_EFIS_CPT_VOR_BUTTON` | `L:INI_EFIS_CPT_VOR_BUTTON` | Basış | Okuma ve yazma |
| Kaptan NDB | `L:INI_EFIS_CPT_NDB_BUTTON` | `L:INI_EFIS_CPT_NDB_BUTTON` | Basış | Okuma ve yazma |
| Kaptan WPT | `L:INI_EFIS_CPT_FIXES_BUTTON` | `L:INI_EFIS_CPT_FIXES_BUTTON` | Basış | Okuma ve yazma |
| Kaptan ND modu | `L:ini_map_mode_capt_switch` | `InputEvent AIRLINER_ND_MAP_MODE_CPT` | Konum | Okuma ve yazma |
| Kaptan ND menzili | `L:ini_map_range_capt_switch` | `InputEvent AIRLINER_ND_MAP_RANGE_CPT` | Konum | Okuma ve yazma |
| Kaptan ADF/VOR 1 | `L:ini_vor_adf1_capt_state` | `InputEvent AIRLINER_ND_VOR_1_CPT` | Konum | Okuma ve yazma |
| Kaptan ADF/VOR 2 | `L:ini_vor_adf2_capt_state` | `InputEvent AIRLINER_ND_VOR_2_CPT` | Konum | Okuma ve yazma |
| Kaptan baro birimi | `L:xmlvar_baro_selector_hpa_1` | `L:xmlvar_baro_selector_hpa_1` | Konum | Okuma ve yazma |
| Kaptan baro ayarı | `KOHLSMAN SETTING MB:1` | `Olay KOHLSMAN_SET` | Konum | Okuma ve yazma |
| Kaptan baro çekme (STD) | `L:INI_1_ALTIMETER_PULL_COMMAND` | `L:INI_1_ALTIMETER_PULL_COMMAND` | Basış | Okuma ve yazma |
| Kaptan kronometre | `L:INI_CPT_CHRONO_BUTTON` | `L:INI_CPT_CHRONO_BUTTON` | Basış | Okuma ve yazma |
| Kaptan TERR ON ND | `L:ini_terr_on_capt` | `L:ini_terr_on_capt` | Konum | Okuma ve yazma |
| Kaptan ekran kaynağı | `L:ini_efis_dmc_norm_state` | `L:ini_efis_dmc_norm_state` | Konum | Okuma ve yazma |
| Kaptan baro basma | `L:INI_1_ALTIMETER_PUSH_COMMAND` | `L:INI_1_ALTIMETER_PUSH_COMMAND` | Basış | Okuma ve yazma |
| Yardımcı pilot LS | `L:ini_ls_fo` | `L:ini_ls_fo` | Konum | Okuma ve yazma |
| Yardımcı pilot CSTR | `L:INI_EFIS_FO_CSTR_BUTTON` | `L:INI_EFIS_FO_CSTR_BUTTON` | Basış | Okuma ve yazma |
| Yardımcı pilot ARPT | `L:INI_EFIS_FO_ARPT_BUTTON` | `L:INI_EFIS_FO_ARPT_BUTTON` | Basış | Okuma ve yazma |
| Yardımcı pilot VOR | `L:INI_EFIS_FO_VOR_BUTTON` | `L:INI_EFIS_FO_VOR_BUTTON` | Basış | Okuma ve yazma |
| Yardımcı pilot NDB | `L:INI_EFIS_FO_NDB_BUTTON` | `L:INI_EFIS_FO_NDB_BUTTON` | Basış | Okuma ve yazma |
| Yardımcı pilot WPT | `L:INI_EFIS_FO_FIXES_BUTTON` | `L:INI_EFIS_FO_FIXES_BUTTON` | Basış | Okuma ve yazma |
| Yardımcı pilot ND modu | `L:ini_map_mode_fo_switch` | `InputEvent AIRLINER_ND_MAP_MODE_FO` | Konum | Okuma ve yazma |
| Yardımcı pilot ND menzili | `L:ini_map_range_fo_switch` | `InputEvent AIRLINER_ND_MAP_RANGE_FO` | Konum | Okuma ve yazma |
| Yardımcı pilot ADF/VOR 1 | `L:ini_vor_adf1_fo_state` | `InputEvent AIRLINER_ND_VOR_1_FO` | Konum | Okuma ve yazma |
| Yardımcı pilot ADF/VOR 2 | `L:ini_vor_adf2_fo_state` | `InputEvent AIRLINER_ND_VOR_2_FO` | Konum | Okuma ve yazma |
| Yardımcı pilot baro birimi | `L:xmlvar_baro_selector_hpa_2` | `L:xmlvar_baro_selector_hpa_2` | Konum | Okuma ve yazma |
| Yardımcı pilot baro ayarı | `KOHLSMAN SETTING MB:2` | `Olay KOHLSMAN_SET` | Konum | Okuma ve yazma |
| Yardımcı pilot baro çekme (STD) | `L:INI_2_ALTIMETER_PULL_COMMAND` | `L:INI_2_ALTIMETER_PULL_COMMAND` | Basış | Okuma ve yazma |
| Yardımcı pilot kronometre | `L:INI_FO_CHRONO_BUTTON` | `L:INI_FO_CHRONO_BUTTON` | Basış | Okuma ve yazma |
| Yardımcı pilot TERR ON ND | `L:ini_terr_on_fo` | `L:ini_terr_on_fo` | Konum | Okuma ve yazma |
| Yardımcı pilot ekran kaynağı | `L:ini_efis_dmc_norm_state_fo` | `L:ini_efis_dmc_norm_state_fo` | Konum | Okuma ve yazma |
| Yardımcı pilot baro basma | `L:INI_2_ALTIMETER_PUSH_COMMAND` | `L:INI_2_ALTIMETER_PUSH_COMMAND` | Basış | Okuma ve yazma |

### fcu

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Flight director 1 | `L:ini_fd1_on` | `L:ini_fd1_on` | Konum | Okuma ve yazma |
| Flight director 2 | `L:ini_fd2_on` | `L:ini_fd2_on` | Konum | Okuma ve yazma |
| SPD/MACH | `L:INI_SPD_MACH_BUTTON` | `L:INI_SPD_MACH_BUTTON` | Basış | Okuma ve yazma |
| HDG-V/S / TRK-FPA | `L:INI_FCU_HDG_VS_COMMAND` | `L:INI_FCU_HDG_VS_COMMAND` | Basış | Okuma ve yazma |
| Metrik irtifa | `L:INI_FCU_ALTITUDE_MODE_COMMAND` | `L:INI_FCU_ALTITUDE_MODE_COMMAND` | Basış | Okuma ve yazma |
| Seçili hız | `L:ini_airspeed_dial` | `L:ini_airspeed_dial` | Konum | Okuma ve yazma |
| Seçili Mach | `L:ini_airspeed_dial` | `L:ini_airspeed_dial` | Konum | Okuma ve yazma |
| Seçili baş | `L:ini_heading_dial` | `L:ini_heading_dial` | Konum | Okuma ve yazma |
| Seçili track | `L:ini_trk_dial` | `L:ini_trk_dial` | Konum | Okuma ve yazma |
| Seçili irtifa | `L:ini_altitude_dial` | `L:ini_altitude_dial` | Konum | Okuma ve yazma |
| Seçili dikey hız | `L:ini_vvi_dial` | `L:ini_vvi_dial` | Konum | Okuma ve yazma |
| Seçili FPA | `L:ini_fpa_dial` | `L:ini_fpa_dial` | Konum | Okuma ve yazma |
| Hız düğmesi çekme | `L:INI_FCU_SELECTED_SPEED_BUTTON` | `L:INI_FCU_SELECTED_SPEED_BUTTON` | Basış | Okuma ve yazma |
| Hız düğmesi basma | `L:INI_FCU_MANAGED_SPEED_BUTTON` | `L:INI_FCU_MANAGED_SPEED_BUTTON` | Basış | Okuma ve yazma |
| Baş düğmesi çekme | `L:INI_FCU_SELECTED_HEADING_BUTTON` | `L:INI_FCU_SELECTED_HEADING_BUTTON` | Basış | Okuma ve yazma |
| Baş düğmesi basma | `L:INI_FCU_MANAGED_HEADING_BUTTON` | `L:INI_FCU_MANAGED_HEADING_BUTTON` | Basış | Okuma ve yazma |
| İrtifa düğmesi çekme | `L:INI_FCU_ALTITUDE_PULL_COMMAND` | `L:INI_FCU_ALTITUDE_PULL_COMMAND` | Basış | Okuma ve yazma |
| İrtifa düğmesi basma | `L:INI_FCU_ALTITUDE_PUSH_COMMAND` | `L:INI_FCU_ALTITUDE_PUSH_COMMAND` | Basış | Okuma ve yazma |
| V/S düğmesi çekme | `L:AP9_BUTTON` | `L:AP9_BUTTON` | Basış | Okuma ve yazma |
| V/S düğmesi basma | `L:INI_FCU_PUSH_COMMAND` | `L:INI_FCU_PUSH_COMMAND` | Basış | Okuma ve yazma |
| LOC | `L:AP6_BUTTON` | `L:AP6_BUTTON` | Basış | Okuma ve yazma |
| APPR | `L:AP7_BUTTON` | `L:AP7_BUTTON` | Basış | Okuma ve yazma |
| EXPED | `L:A320_FCU_EXPEDITE_COMMAND` | `L:A320_FCU_EXPEDITE_COMMAND` | Basış | Okuma ve yazma |
| AP 1 düğmesi | `L:INI_AP1_BUTTON` | `L:INI_AP1_BUTTON` | Basış | Okuma ve yazma |
| AP 2 düğmesi | `L:INI_AP2_BUTTON` | `L:INI_AP2_BUTTON` | Basış | Okuma ve yazma |
| A/THR düğmesi | `L:AP8_BUTTON` | `L:AP8_BUTTON` | Basış | Okuma ve yazma |
| AP 1 devrede | `L:ini_ap1_on` | `L:INI_AP1_BUTTON` | Uçuran pilottan izlenir | Okuma ve yazma |
| AP 2 devrede | `L:ini_ap2_on` | `L:INI_AP2_BUTTON` | Uçuran pilottan izlenir | Okuma ve yazma |
| A/THR kurulu veya etkin | `L:ini_autothrottle_armed` | `L:AP8_BUTTON` | Uçuran pilottan izlenir | Okuma ve yazma |
| LOC kurulu | `L:ini_localizer_button` | `L:AP6_BUTTON` | Uçuran pilottan izlenir | Okuma ve yazma |
| APPR kurulu | `L:ini_approach_button` | `L:AP7_BUTTON` | Uçuran pilottan izlenir | Okuma ve yazma |

### ecam

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| ECAM ENG | `L:PUSH_ECAM_ENG` | `L:PUSH_ECAM_ENG` | Basış | Okuma ve yazma |
| ECAM BLEED | `L:PUSH_ECAM_BLEED` | `L:PUSH_ECAM_BLEED` | Basış | Okuma ve yazma |
| ECAM PRESS | `L:PUSH_ECAM_PRESS` | `L:PUSH_ECAM_PRESS` | Basış | Okuma ve yazma |
| ECAM ELEC | `L:PUSH_ECAM_ELEC_AC` | `L:PUSH_ECAM_ELEC_AC` | Basış | Okuma ve yazma |
| ECAM HYD | `L:PUSH_ECAM_HYD` | `L:PUSH_ECAM_HYD` | Basış | Okuma ve yazma |
| ECAM FUEL | `L:PUSH_ECAM_FUEL` | `L:PUSH_ECAM_FUEL` | Basış | Okuma ve yazma |
| ECAM COND | `L:PUSH_ECAM_COND` | `L:PUSH_ECAM_COND` | Basış | Okuma ve yazma |
| ECAM DOOR | `L:PUSH_ECAM_DOOR` | `L:PUSH_ECAM_DOOR` | Basış | Okuma ve yazma |
| ECAM WHEEL | `L:PUSH_ECAM_WHEEL` | `L:PUSH_ECAM_WHEEL` | Basış | Okuma ve yazma |
| ECAM FCTL | `L:PUSH_ECAM_FCTL` | `L:PUSH_ECAM_FCTL` | Basış | Okuma ve yazma |
| ECAM STS | `L:PUSH_ECAM_STS` | `L:PUSH_ECAM_STS` | Basış | Okuma ve yazma |
| ECAM RCL | `L:PUSH_ECAM_RCL` | `L:PUSH_ECAM_RCL` | Basış | Okuma ve yazma |
| ECAM ALL | `L:PUSH_ECAM_ALL` | `L:PUSH_ECAM_ALL` | Basış | Okuma ve yazma |
| ECAM TOCONFIG | `L:PUSH_ECAM_TOCONFIG` | `L:PUSH_ECAM_TOCONFIG` | Basış | Okuma ve yazma |
| ECAM CLR | `L:PUSH_ECAM_CLR` | `L:PUSH_ECAM_CLR` | Basış | Okuma ve yazma |
| Master caution | `L:INI_MASTER_CAUTION_COMMAND` | `L:INI_MASTER_CAUTION_COMMAND` | Basış | Okuma ve yazma |
| Master warning | `L:INI_MASTER_WARNING_COMMAND` | `L:INI_MASTER_WARNING_COMMAND` | Basış | Okuma ve yazma |
| ATT HDG geçiş | `L:ini_att_hdg_state` | `InputEvent AIRLINER_SWP_ATT_HDG` | Konum | Okuma ve yazma |
| Air data geçiş | `L:ini_air_data_state` | `InputEvent AIRLINER_SWP_AIR_DATA` | Konum | Okuma ve yazma |
| EIS DMC geçiş | `L:ini_swp_eis_dmc` | `InputEvent AIRLINER_SWP_EIS_DMC` | Konum | Okuma ve yazma |
| ECAM/ND geçiş | `L:ini_swp_ecam_nd_xfr` | `InputEvent AIRLINER_SWP_ECAM_ND_XFR` | Konum | Okuma ve yazma |

### radio

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| COM 1 aktif | `COM ACTIVE FREQUENCY:1` | `Olay COM_RADIO_SET_HZ` | Konum | Okuma ve yazma |
| COM 1 yedek | `COM STANDBY FREQUENCY:1` | `Olay COM_STBY_RADIO_SET_HZ` | Konum | Okuma ve yazma |
| COM 2 aktif | `COM ACTIVE FREQUENCY:2` | `Olay COM2_RADIO_SET_HZ` | Konum | Okuma ve yazma |
| COM 2 yedek | `COM STANDBY FREQUENCY:2` | `Olay COM2_STBY_RADIO_SET_HZ` | Konum | Okuma ve yazma |
| COM 3 aktif | `COM ACTIVE FREQUENCY:3` | `Olay COM3_RADIO_SET_HZ` | Konum | Okuma ve yazma |
| COM 3 yedek | `COM STANDBY FREQUENCY:3` | `Olay COM3_STBY_RADIO_SET_HZ` | Konum | Okuma ve yazma |
| Transponder kodu | `TRANSPONDER CODE:1` | `Olay XPNDR_SET` | Konum | Okuma ve yazma |
| TCAS modu | `L:ini_tcas_mode_pedestal` | `InputEvent AIRLINER_TCAS_STBY` | Konum | Okuma ve yazma |
| Transponder modu | `L:ini_tcas_stby_state` | `InputEvent AIRLINER_TCAS_MODE` | Konum | Okuma ve yazma |
| TCAS trafik aralığı | `L:ini_tcas_mode` | `InputEvent AIRLINER_TCAS_ABV` | Konum | Okuma ve yazma |
| ATC sistemi 1/2 | `L:ini_tcas_atc_state` | `InputEvent INSTRUMENT_TCAS_ATC_SYS_IE_ID` | Konum | Okuma ve yazma |
| İrtifa bildirimi | `InputEvent INSTRUMENT_TCAS_ALT_RPTG_IE_ID` | `InputEvent INSTRUMENT_TCAS_ALT_RPTG_IE_ID` | Konum | Okuma ve yazma |
| Hava radarı sistemi | `L:ini_wx_sys_switch` | `InputEvent AIRLINER_WER_SWITCH_PWS` | Konum | Okuma ve yazma |
| Hava radarı kazancı | `L:ini_wxr_gain` | `InputEvent AIRLINER_WXR_GAIN` | Konum | Okuma ve yazma |
| Kaptan hava radarı modu | `L:a320_wxr_mode_cpt` | `L:a320_wxr_mode_cpt` | Konum | Okuma ve yazma |
| Yardımcı pilot hava radarı modu | `L:a320_wxr_mode_fo` | `L:a320_wxr_mode_fo` | Konum | Okuma ve yazma |
| Hava radarı TURB | `L:a320_wxr_sel_turb` | `L:a320_wxr_sel_turb` | Konum | Okuma ve yazma |
| Hava radarı HZD | `L:a320_wxr_sel_hzd` | `L:a320_wxr_sel_hzd` | Konum | Okuma ve yazma |
| Kaptan RMP güç | `L:ini_rmp1_state` | `L:ini_rmp1_state` | Konum | Okuma ve yazma |
| Kaptan RMP seçili telsiz | `L:ini_selected_radio_cpt` | `L:ini_selected_radio_cpt` | Konum | Okuma ve yazma |
| Kaptan RMP NAV | `L:INI_COMM_NAV_CPT_COMMAND` | `L:INI_COMM_NAV_CPT_COMMAND` | Basış | Okuma ve yazma |
| Kaptan RMP VOR | `L:INI_COMM_VOR_CPT_COMMAND` | `L:INI_COMM_VOR_CPT_COMMAND` | Basış | Okuma ve yazma |
| Kaptan RMP LS | `L:INI_COMM_LS_CPT_COMMAND` | `L:INI_COMM_LS_CPT_COMMAND` | Basış | Okuma ve yazma |
| Kaptan RMP ADF | `L:INI_COMM_ADF_CPT_COMMAND` | `L:INI_COMM_ADF_CPT_COMMAND` | Basış | Okuma ve yazma |
| Yardımcı pilot RMP güç | `L:ini_rmp2_state` | `L:ini_rmp2_state` | Konum | Okuma ve yazma |
| Yardımcı pilot RMP seçili telsiz | `L:ini_selected_radio_fo` | `L:ini_selected_radio_fo` | Konum | Okuma ve yazma |
| Yardımcı pilot RMP NAV | `L:INI_COMM_NAV_FO_COMMAND` | `L:INI_COMM_NAV_FO_COMMAND` | Basış | Okuma ve yazma |
| Yardımcı pilot RMP VOR | `L:INI_COMM_VOR_FO_COMMAND` | `L:INI_COMM_VOR_FO_COMMAND` | Basış | Okuma ve yazma |
| Yardımcı pilot RMP LS | `L:INI_COMM_LS_FO_COMMAND` | `L:INI_COMM_LS_FO_COMMAND` | Basış | Okuma ve yazma |
| Yardımcı pilot RMP ADF | `L:INI_COMM_ADF_FO_COMMAND` | `L:INI_COMM_ADF_FO_COMMAND` | Basış | Okuma ve yazma |

### atc

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| ATC penceresi yanıtı 0 | `ATC_MENU_0` | `Olay ATC_MENU_0` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 1 | `ATC_MENU_1` | `Olay ATC_MENU_1` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 2 | `ATC_MENU_2` | `Olay ATC_MENU_2` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 3 | `ATC_MENU_3` | `Olay ATC_MENU_3` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 4 | `ATC_MENU_4` | `Olay ATC_MENU_4` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 5 | `ATC_MENU_5` | `Olay ATC_MENU_5` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 6 | `ATC_MENU_6` | `Olay ATC_MENU_6` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 7 | `ATC_MENU_7` | `Olay ATC_MENU_7` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 8 | `ATC_MENU_8` | `Olay ATC_MENU_8` | Basış | Okuma ve yazma |
| ATC penceresi yanıtı 9 | `ATC_MENU_9` | `Olay ATC_MENU_9` | Basış | Okuma ve yazma |

### fire

| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |
| --- | --- | --- | --- | --- |
| Yangın kolu ENG1 | `L:ini_fire_handle_eng1` | `L:ini_fire_handle_eng1` | Konum | Okuma ve yazma |
| Yangın kolu ENG2 | `L:ini_fire_handle_eng2` | `L:ini_fire_handle_eng2` | Konum | Okuma ve yazma |
| Yangın kolu APU | `L:ini_fire_handle_apu` | `L:ini_fire_handle_apu` | Konum | Okuma ve yazma |

### mcdu1

71 tuş, `L:INI_MCDU1_<TUŞ>` üzerinden okunur ve yazılır; geçmişi saklanır. Gerçek uçakta denenen: 71.

### mcdu2

71 tuş, `L:INI_MCDU2_<TUŞ>` üzerinden okunur ve yazılır; geçmişi saklanır. Gerçek uçakta denenen: 71.

### Eşitlenmeyenler

| Kontrol | Neden |
| --- | --- |
| Ses paneli seviye ve seçimleri | Kişisel ayar; bilinçli olarak paylaşılmaz. |
| Ekran ve panel parlaklığı | Kişisel ayar; bilinçli olarak paylaşılmaz. |
| IDG ayırma, acil jeneratör testi, RAT | Geri alınamaz; otomatik uygulanmaz. |
| Söndürücü tüpleri ve tahliye komutu | Geri alınamaz; otomatik uygulanmaz. |
| Tablet sayfaları, güç düğmesi, metin alanları ve parlaklığı | Tablet bunları dışarıya açmıyor; uçağa yazdığı değerler paylaşılır. |
| Tepsiler, kolçaklar ve koltuk hareketi | Uçak bunları yalnızca görsel olarak oynatıyor; değişken veya çalışan bir event sunmuyor. |
| Yerleşik ATC mesajları ve fareyle verilen yanıtlar | Simülatör mesaj metinlerini ve fare seçimlerini dışarıya açmıyor. |
| DCDU tuşları | Uçak ne kokpit eventine ne de bilinen bir değişkene tepki veriyor. |
<!-- /tablo -->
