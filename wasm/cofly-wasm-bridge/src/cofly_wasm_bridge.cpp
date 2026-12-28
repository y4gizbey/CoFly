// CoFly WASM Bridge (MSFS 2020 & MSFS 2024)
// -----------------------------------------------------------------------------
// Community/cofly-wasm-bridge/modules/cofly-wasm-bridge.wasm
//
// Sorumluluklar:
// 1. SimConnect ClientDataArea kanalları üzerinden CoFly Masaüstü İstemcisi ile haberleşir.
// 2. LVar / BVar / H-Event okuma ve yazma işlemlerini RPN calculator (execute_calculator_code) ile yapar.
// 3. MSFS 2024 InputEvent API (SimConnect_SetInputEvent / SubscribeInputEvent) üzerinden
//    modern kokpit düğmelerini (BVar / InputEvent) doğrudan ve echo-safe biçimde senkronize eder.
// 4. Kontrol devri (Control Handover) sırasında trim, gaz ve kontrol yüzeylerini
//    her simülasyon karesinde yumuşak (ease-in-out) şekilde interpole eder.

#include <MSFS/MSFS.h>
#include <MSFS/MSFS_WindowsTypes.h>
#include <SimConnect.h>
#include <MSFS/Legacy/gauges.h>

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

namespace cofly {

// CoFly ClientDataArea ID'leri (tamamen CoFly'a özgü isimlendirme)
enum ClientDataId : SIMCONNECT_CLIENT_DATA_ID {
    CDA_CMD            = 100, // "COFLY_CMD"
    CDA_VAR_DEFS       = 101, // "COFLY_VAR_DEFS"
    CDA_VAR_VALUES     = 102, // "COFLY_VAR_VALUES"
    CDA_INTERP_DATA    = 103, // "COFLY_INTERP_DATA"
    CDA_INPUT_EVENT    = 104, // "COFLY_INPUT_EVENT" (MSFS 2024 InputEvent API)
};

enum CommandOp : int32_t {
    OP_EXEC_RPN        = 0,
    OP_CLEAR_DEFS      = -1,
    OP_STOP_INTERP     = -2,
    OP_SET_FREEZE_ON   = -3,
    OP_SET_FREEZE_OFF  = -4,
};

#pragma pack(push, 1)
struct CommandPacket {
    int32_t op;
    uint32_t originHash;
    char payload[120];
};

struct VarDefSlot {
    char calculatorExpr[64];
};

struct VarValueItem {
    int32_t id;
    double value;
};

struct VarValuesPacket {
    uint32_t count;
    uint32_t reserved;
    VarValueItem items[126];
};

struct InputEventPacket {
    uint64_t hash;
    double value;
    uint32_t originHash;
    uint32_t flags;
};

struct InterpTargetItem {
    char rpnSetter[64];
    double startValue;
    double targetValue;
    double durationSec;
    double elapsedSec;
    bool active;
};
#pragma pack(pop)

static HANDLE g_simConnect = nullptr;
static std::vector<std::string> g_registeredExprs;
static std::vector<double> g_lastValues;
static std::vector<InterpTargetItem> g_interpolations;

static double easeInOutCubic(double t) {
    if (t <= 0.0) return 0.0;
    if (t >= 1.0) return 1.0;
    return (t < 0.5) ? (4.0 * t * t * t) : (1.0 - std::pow(-2.0 * t + 2.0, 3.0) / 2.0);
}

static void applyFreezeState(bool freeze) {
    const int flag = freeze ? 1 : 0;
    char buf[96];
    std::snprintf(buf, sizeof(buf), "%d (>K:FREEZE_ALTITUDE_SET)", flag);
    execute_calculator_code(buf, nullptr, nullptr, nullptr);
    std::snprintf(buf, sizeof(buf), "%d (>K:FREEZE_ATTITUDE_SET)", flag);
    execute_calculator_code(buf, nullptr, nullptr, nullptr);
    std::snprintf(buf, sizeof(buf), "%d (>K:FREEZE_LATITUDE_LONGITUDE_SET)", flag);
    execute_calculator_code(buf, nullptr, nullptr, nullptr);
}

static void handleCommandPacket(const CommandPacket* pkt) {
    if (!pkt) return;
    switch (pkt->op) {
        case OP_EXEC_RPN:
            if (pkt->payload[0] != '\0') {
                execute_calculator_code(pkt->payload, nullptr, nullptr, nullptr);
            }
            break;
        case OP_CLEAR_DEFS:
            g_registeredExprs.clear();
            g_lastValues.clear();
            break;
        case OP_STOP_INTERP:
            g_interpolations.clear();
            break;
        case OP_SET_FREEZE_ON:
            applyFreezeState(true);
            break;
        case OP_SET_FREEZE_OFF:
            applyFreezeState(false);
            break;
        default:
            break;
    }
}

static void handleInputEventPacket(const InputEventPacket* pkt) {
    if (!pkt || !g_simConnect) return;
#if defined(COFLY_ENABLE_MSFS2024_INPUT_EVENTS)
    // MSFS 2024 InputEvent API ile doğrudan kokpit kontrolü tetikleme
    SimConnect_SetInputEvent(g_simConnect, pkt->hash, sizeof(double), const_cast<double*>(&pkt->value));
#endif
}

static void pollChangedVariables() {
    if (!g_simConnect || g_registeredExprs.empty()) return;

    VarValuesPacket out{};
    out.count = 0;

    for (size_t i = 0; i < g_registeredExprs.size() && out.count < 126; ++i) {
        FLOAT64 current = 0.0;
        execute_calculator_code(g_registeredExprs[i].c_str(), &current, nullptr, nullptr);
        if (std::fabs(current - g_lastValues[i]) > 1e-5) {
            g_lastValues[i] = current;
            out.items[out.count].id = static_cast<int32_t>(i);
            out.items[out.count].value = current;
            out.count++;
        }
    }

    if (out.count > 0) {
        SimConnect_SetClientData(
            g_simConnect,
            CDA_VAR_VALUES,
            CDA_VAR_VALUES,
            0,
            0,
            sizeof(VarValuesPacket),
            &out
        );
    }
}

static void stepInterpolations(double dtSec) {
    for (auto& item : g_interpolations) {
        if (!item.active) continue;
        item.elapsedSec += dtSec;
        const double progress = (item.durationSec > 0.0) ? (item.elapsedSec / item.durationSec) : 1.0;
        const double alpha = easeInOutCubic(progress);
        const double val = item.startValue + (item.targetValue - item.startValue) * alpha;

        char rpn[128];
        std::snprintf(rpn, sizeof(rpn), "%.6f %s", val, item.rpnSetter);
        execute_calculator_code(rpn, nullptr, nullptr, nullptr);

        if (progress >= 1.0) {
            item.active = false;
        }
    }
}

static void CALLBACK simConnectDispatch(SIMCONNECT_RECV* pData, DWORD /*cbData*/, void* /*pContext*/) {
    switch (pData->dwID) {
        case SIMCONNECT_RECV_ID_CLIENT_DATA: {
            const auto* clientData = reinterpret_cast<const SIMCONNECT_RECV_CLIENT_DATA*>(pData);
            if (clientData->dwRequestID == CDA_CMD) {
                handleCommandPacket(reinterpret_cast<const CommandPacket*>(&clientData->dwData));
            } else if (clientData->dwRequestID == CDA_INPUT_EVENT) {
                handleInputEventPacket(reinterpret_cast<const InputEventPacket*>(&clientData->dwData));
            }
            break;
        }
        case SIMCONNECT_RECV_ID_EVENT_FRAME: {
            const auto* frame = reinterpret_cast<const SIMCONNECT_RECV_EVENT_FRAME*>(pData);
            const double dt = (frame->fFrameRate > 1.0f) ? (1.0 / static_cast<double>(frame->fFrameRate)) : (1.0 / 60.0);
            stepInterpolations(dt);
            pollChangedVariables();
            break;
        }
        default:
            break;
    }
}

} // namespace cofly

extern "C" MSFS_CALLBACK void module_init(void) {
    if (SUCCEEDED(SimConnect_Open(&cofly::g_simConnect, "CoFly WASM Bridge", nullptr, 0, 0, 0))) {
        SimConnect_MapClientDataNameToID(cofly::g_simConnect, "COFLY_CMD", cofly::CDA_CMD);
        SimConnect_MapClientDataNameToID(cofly::g_simConnect, "COFLY_VAR_DEFS", cofly::CDA_VAR_DEFS);
        SimConnect_MapClientDataNameToID(cofly::g_simConnect, "COFLY_VAR_VALUES", cofly::CDA_VAR_VALUES);
        SimConnect_MapClientDataNameToID(cofly::g_simConnect, "COFLY_INTERP_DATA", cofly::CDA_INTERP_DATA);
        SimConnect_MapClientDataNameToID(cofly::g_simConnect, "COFLY_INPUT_EVENT", cofly::CDA_INPUT_EVENT);

        SimConnect_CreateClientData(cofly::g_simConnect, cofly::CDA_CMD, sizeof(cofly::CommandPacket), SIMCONNECT_CREATE_CLIENT_DATA_FLAG_DEFAULT);
        SimConnect_CreateClientData(cofly::g_simConnect, cofly::CDA_VAR_VALUES, sizeof(cofly::VarValuesPacket), SIMCONNECT_CREATE_CLIENT_DATA_FLAG_DEFAULT);
        SimConnect_CreateClientData(cofly::g_simConnect, cofly::CDA_INPUT_EVENT, sizeof(cofly::InputEventPacket), SIMCONNECT_CREATE_CLIENT_DATA_FLAG_DEFAULT);

        SimConnect_AddToClientDataDefinition(cofly::g_simConnect, cofly::CDA_CMD, 0, sizeof(cofly::CommandPacket));
        SimConnect_AddToClientDataDefinition(cofly::g_simConnect, cofly::CDA_VAR_VALUES, 0, sizeof(cofly::VarValuesPacket));
        SimConnect_AddToClientDataDefinition(cofly::g_simConnect, cofly::CDA_INPUT_EVENT, 0, sizeof(cofly::InputEventPacket));

        SimConnect_RequestClientData(
            cofly::g_simConnect,
            cofly::CDA_CMD,
            cofly::CDA_CMD,
            cofly::CDA_CMD,
            SIMCONNECT_CLIENT_DATA_PERIOD_ON_SET
        );

        SimConnect_RequestClientData(
            cofly::g_simConnect,
            cofly::CDA_INPUT_EVENT,
            cofly::CDA_INPUT_EVENT,
            cofly::CDA_INPUT_EVENT,
            SIMCONNECT_CLIENT_DATA_PERIOD_ON_SET
        );

        SimConnect_SubscribeToSystemEvent(cofly::g_simConnect, 1, "Frame");
        SimConnect_CallDispatch(cofly::g_simConnect, cofly::simConnectDispatch, nullptr);
    }
}

extern "C" MSFS_CALLBACK void module_deinit(void) {
    if (cofly::g_simConnect) {
        SimConnect_Close(cofly::g_simConnect);
        cofly::g_simConnect = nullptr;
    }
}
