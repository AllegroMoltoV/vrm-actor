#include <obs-module.h>
#include "expression.hpp"
#include <string>
#include "camera.hpp"
#include "model.hpp"
#include <algorithm>
#include <iterator>
#include <atomic>
#include <cmath>
#include <filesystem>
#include <util/platform.h>
#include <mmdeviceapi.h>
#include <wrl/client.h>
OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE("vrm-actor", "en-US")

namespace {
// OBS resolves "default" to eCommunications. Follow the Windows recording
// default instead, passing WASAPI a concrete endpoint ID.
std::string defaultInput()
{
    using Microsoft::WRL::ComPtr;
    const auto hr=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
    if (FAILED(hr) && hr!=RPC_E_CHANGED_MODE) return {};
    std::string id;
    {
        ComPtr<IMMDeviceEnumerator> devices;
        ComPtr<IMMDevice> device;
        LPWSTR value=nullptr;
        if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,
                                      IID_PPV_ARGS(devices.GetAddressOf()))) &&
            SUCCEEDED(devices->GetDefaultAudioEndpoint(eCapture,eConsole,device.GetAddressOf())) &&
            SUCCEEDED(device->GetId(&value))) {
            char *utf8=nullptr;
            os_wcs_to_utf8_ptr(value,0,&utf8);
            if (utf8) id=utf8;
            bfree(utf8);
            CoTaskMemFree(value);
        }
    }
    if (SUCCEEDED(hr)) CoUninitialize();
    return id;
}

constexpr const char *poses[] = {"Default", "Elegant", "Confident", "Bold", "Cute", "Focused", "Playful"};

struct Actor {
    obs_source_t *owner = nullptr;
    obs_source_t *browser = nullptr;
    obs_source_t *microphone = nullptr;
    Camera camera;
    std::string cameraId, microphoneId, openedId;
    std::string endpoint;
    uint64_t nextCheck=0;
    std::atomic<float> level{0};
    std::atomic<bool> centerRequested{false};
    std::atomic<uint64_t> updated{0};
    float elapsed=0;
    std::string requested, loading;
    std::future<std::shared_ptr<actor::Model>> pending;
    std::shared_ptr<actor::Model> model;
    std::string resting, pose;

    static void sample(void *ptr, obs_source_t *, const audio_data *block, bool muted)
    {
        auto &self=*static_cast<Actor *>(ptr);
        double energy=0;
        size_t count=0;
        if (!muted) {
            for (auto *plane:block->data) {
                if (!plane) break;
                const auto *samples=reinterpret_cast<const float *>(plane);
                for (size_t i=0;i<block->frames;++i) energy+=samples[i]*samples[i];
                count+=block->frames;
            }
        }
        self.level.store(count ? float(std::clamp((std::sqrt(energy/count)-.005)*9.,0.,1.)) : 0.f);
        self.updated.store(os_gettime_ns());
    }
    void detach()
    {
        if (microphone) {
            obs_source_remove_audio_capture_callback(microphone,sample,this);
            obs_source_dec_active(microphone);
            obs_source_release(microphone);
            microphone=nullptr;
        }
        openedId.clear();
        level.store(0);
        updated.store(0);
    }
    void selectMicrophone()
    {
        if (microphoneId=="default") {
            const auto now=os_gettime_ns();
            if (now>=nextCheck) {
                endpoint=defaultInput();
                nextCheck=now+2000000000ULL;
            }
        } else endpoint=microphoneId;
        if (openedId==endpoint) return;
        detach();
        if (endpoint.empty()) return;
        openedId=endpoint;
        auto *settings=obs_data_create();
        obs_data_set_string(settings,"device_id",openedId.c_str());
        microphone=obs_source_create_private("wasapi_input_capture","VRM Actor microphone",settings);
        obs_data_release(settings);
        if (!microphone) {
            blog(LOG_WARNING,"VRM Actor: microphone initialization failed");
            return;
        }
        // Never route the analysis signal to any OBS audio track or monitor.
        obs_source_set_audio_mixers(microphone,0);
        obs_source_set_monitoring_type(microphone,OBS_MONITORING_TYPE_NONE);
        obs_source_add_audio_capture_callback(microphone,sample,this);
        obs_source_inc_active(microphone);
    }
    void tick(float seconds)
    {
        elapsed+=seconds;
        if (!obs_source_showing(owner)) {
            camera.select("");
            detach();
            return;
        }
        if (pending.valid() && pending.wait_for(std::chrono::seconds(0))==std::future_status::ready) {
            try { model=pending.get(); }
            catch (const std::exception &) { blog(LOG_WARNING,"VRM Actor: model read failed"); }
        }
        if (!pending.valid() && requested!=loading) {
            model.reset();
            loading=requested;
            if (!loading.empty()) pending=std::async(std::launch::async,actor::openModel,loading);
        }
        camera.select(cameraId);
        selectMicrophone();
        auto *event=obs_data_create();
        // libobs only retains the current async frame until its next video tick.
        camera.append(event);
        if (elapsed<.05f && !obs_data_has_user_value(event,"frame")) {
            obs_data_release(event);
            return;
        }
        elapsed=0;
        obs_data_set_bool(event,"center",centerRequested.exchange(false));
        obs_data_set_string(event,"model",model ? model->path.c_str() : "");
        obs_data_set_string(event,"resting",resting.c_str());
        obs_data_set_string(event,"pose",pose.c_str());
        obs_data_set_double(event,"level",os_gettime_ns()-updated.load()<150000000 ? level.load() : 0);
        calldata_t args{};
        calldata_set_string(&args,"eventName","vrmActor");
        calldata_set_string(&args,"jsonString",obs_data_get_json(event));
        proc_handler_call(obs_source_get_proc_handler(browser),"javascript_event",&args);
        calldata_free(&args);
        obs_data_release(event);
    }
    ~Actor()
    {
        detach();
        if (browser) obs_source_release(browser);
    }
};

void update(void *data, obs_data_t *settings)
{
    auto &actor = *static_cast<Actor *>(data);
    actor.requested = obs_data_get_string(settings, "model");
    actor.resting = obs_data_get_string(settings, "resting_expression");
    actor.pose = obs_data_get_string(settings, "pose");
    if (std::find(std::begin(poses), std::end(poses), actor.pose) == std::end(poses))
        actor.pose = "Default";
    actor.cameraId=obs_data_get_string(settings,"camera");
    actor.microphoneId=obs_data_get_string(settings,"microphone");
    actor.nextCheck=0;
}

void deviceList(obs_properties_t *props,const char *key,const char *label,const char *source,const char *field)
{
    auto *devices=obs_properties_add_list(props,key,obs_module_text(label),OBS_COMBO_TYPE_LIST,OBS_COMBO_FORMAT_STRING);
    obs_property_list_add_string(devices,obs_module_text("Off"),"");
    if (auto *options=obs_get_source_properties(source)) {
        if (auto *items=obs_properties_get(options,field))
            for (size_t i=0;i<obs_property_list_item_count(items);++i)
                obs_property_list_add_string(devices,obs_property_list_item_name(items,i),obs_property_list_item_string(items,i));
        obs_properties_destroy(options);
    }
}

obs_properties_t *properties(void *)
{
    auto *props = obs_properties_create();
    obs_properties_add_path(props, "model", obs_module_text("Model"), OBS_PATH_FILE, "VRM (*.vrm)", nullptr);
    deviceList(props,"camera","Camera","dshow_input","video_device_id");
    obs_properties_add_button(props,"center",obs_module_text("Center"),
        [](obs_properties_t *,obs_property_t *,void *ptr) {
            if (ptr) static_cast<Actor *>(ptr)->centerRequested.store(true);
            return false;
        });
    deviceList(props,"microphone","Microphone","wasapi_input_capture","device_id");
    auto *list = obs_properties_add_list(props, "resting_expression", obs_module_text("RestingExpression"),
                                         OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_STRING);
    for (auto name : actor::expressions)
        obs_property_list_add_string(list, name.data(), name.data());
    auto *poseList = obs_properties_add_list(props, "pose", obs_module_text("Pose"),
                                             OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_STRING);
    for (auto name : poses)
        obs_property_list_add_string(poseList, name, name);
    return props;
}
}

bool obs_module_load(void)
{
    static obs_source_info info{};
    info.id = "vrm-actor";
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW;
    info.get_width = info.get_height = [](void *) { return 1080u; };
    info.video_tick=[](void *ptr,float seconds){static_cast<Actor *>(ptr)->tick(seconds);};
    info.video_render=[](void *ptr,gs_effect_t *){obs_source_video_render(static_cast<Actor *>(ptr)->browser);};
    info.enum_active_sources=[](void *ptr,obs_source_enum_proc_t cb,void *param){
        auto *a=static_cast<Actor *>(ptr);
        cb(a->owner,a->browser,param);
    };
    info.get_name = [](void *) { return "VRM Actor"; };
    info.get_defaults = [](obs_data_t *settings) {
        obs_data_set_default_string(settings, "resting_expression", actor::initial.data());
        obs_data_set_default_string(settings,"pose","Default");
        obs_data_set_default_string(settings,"microphone","default");
    };
    info.create = [](obs_data_t *settings, obs_source_t *owner) -> void * {
        auto *file=obs_module_file("web/index.html");
        if (!file) return nullptr;
        auto *page=obs_data_create();
        obs_data_set_bool(page,"is_local_file",true);
        const auto absolute=std::filesystem::absolute(std::filesystem::u8path(file)).lexically_normal().generic_u8string();
        obs_data_set_string(page,"local_file",reinterpret_cast<const char *>(absolute.c_str()));
        obs_data_set_int(page,"width",1080);
        obs_data_set_int(page,"height",1080);
        obs_data_set_int(page,"webpage_control_level",0);
        obs_data_set_string(page,"css","");
        bfree(file);
        auto *instance = new Actor;
        instance->owner=owner;
        instance->browser=obs_source_create_private("browser_source","VRM Actor renderer",page);
        obs_data_release(page);
        if (!instance->browser) { delete instance; return nullptr; }
        update(instance, settings);
        return instance;
    };
    info.update = update;
    info.get_properties = properties;
    info.destroy = [](void *data) { delete static_cast<Actor *>(data); };
    obs_register_source(&info);
    return true;
}
