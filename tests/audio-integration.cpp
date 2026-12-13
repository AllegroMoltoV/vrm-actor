// Load only in a portable OBS test scene. No audio buffers are retained.
#include <obs-module.h>
#include <atomic>
#include <cmath>
#include <cstring>
OBS_DECLARE_MODULE()

namespace {
struct Tone {
    unsigned phase=0;
};
obs_audio_data *tone(void *ptr,obs_audio_data *block)
{
    auto &state=*static_cast<Tone *>(ptr);
    for (size_t i=0;i<block->frames;++i) {
        const auto value=float(.14*std::sin(state.phase*6.283185307179586/120));
        for (size_t channel=0;channel<2 && block->data[channel];++channel)
            reinterpret_cast<float *>(block->data[channel])[i]=value;
        state.phase=(state.phase+1)%120;
    }
    return block;
}
bool findMic(void *param,obs_source_t *s)
{
    if (std::strcmp(obs_source_get_id(s),"wasapi_input_capture")==0 &&
        std::strcmp(obs_source_get_name(s),"VRM Actor microphone")==0)
        *static_cast<obs_source_t **>(param)=obs_source_get_ref(s);
    return true;
}
void inject()
{
    obs_source_t *s=nullptr;
    obs_enum_all_sources(findMic,&s);
    if (!s) return;
    auto *filter=obs_source_get_filter_by_name(s,"test input");
    if (!filter) {
        blog(LOG_INFO,"VRM test: private microphone track mask=%u",obs_source_get_audio_mixers(s));
        filter=obs_source_create_private("vrm-test-tone","test input",nullptr);
        if (filter) obs_source_filter_add(s,filter);
    }
    obs_source_release(filter);
    obs_source_release(s);
}
std::atomic<unsigned> frames[MAX_AUDIO_MIXES]{};
std::atomic<unsigned> signal[MAX_AUDIO_MIXES]{};
void inspect(void *,size_t mix,audio_data *block)
{
    frames[mix]+=block->frames;
    for (size_t ch=0;ch<2;++ch) {
        const float *samples=reinterpret_cast<float *>(block->data[ch]);
        if (!samples) continue;
        for (size_t i=0;i<block->frames;++i)
            if (samples[i]!=0.f) {
                ++signal[mix];
                return;
            }
    }
}
void report(void *,float seconds)
{
    static float elapsed=0;
    elapsed+=seconds;
    if (elapsed<2.f) return;
    elapsed=0;
    inject();
    unsigned valid=0, audible=0;
    for (size_t i=0;i<MAX_AUDIO_MIXES;++i) {
        if (frames[i].exchange(0)) ++valid;
        if (signal[i].exchange(0)) ++audible;
    }
    blog(LOG_INFO,"VRM test: tracks=%u nonzero=%u",valid,audible);
}
}
bool obs_module_load()
{
    static obs_source_info info{};
    info.id="vrm-test-tone";
    info.type=OBS_SOURCE_TYPE_FILTER;
    info.output_flags=OBS_SOURCE_AUDIO;
    info.get_name=[](void *){return "Integration test tone";};
    info.create=[](obs_data_t *,obs_source_t *)->void *{return new Tone;};
    info.destroy=[](void *ptr){delete static_cast<Tone *>(ptr);};
    info.filter_audio=tone;
    obs_register_source(&info);
    auto *audio=obs_get_audio();
    if (!audio) return false;
    audio_convert_info conversion{48000,AUDIO_FORMAT_FLOAT_PLANAR,SPEAKERS_STEREO,false};
    for (size_t i=0;i<MAX_AUDIO_MIXES;++i)
        if (!audio_output_connect(audio,i,&conversion,inspect,nullptr)) {
            while(i) audio_output_disconnect(audio,--i,inspect,nullptr);
            return false;
        }
    obs_add_tick_callback(report,nullptr);
    return true;
}
void obs_module_unload()
{
    obs_remove_tick_callback(report,nullptr);
    for (size_t i=0;i<MAX_AUDIO_MIXES;++i)
        audio_output_disconnect(obs_get_audio(),i,inspect,nullptr);
}
