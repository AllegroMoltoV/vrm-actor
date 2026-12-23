#include <obs.h>
#include "../src/model.hpp"
#include <cstring>
#include <cstdio>

static bool verify()
{
    const char *id="vrm-actor";
    const auto flags=obs_get_source_output_flags(id);
    if (!(flags & OBS_SOURCE_VIDEO) || (flags & OBS_SOURCE_AUDIO))
        return false;
    auto *defaults=obs_get_source_defaults(id);
    if (!defaults) return false;
    const bool valid=std::strcmp(obs_data_get_string(defaults,"pose"),"Default")==0 &&
        std::strcmp(obs_data_get_string(defaults,"resting_expression"),"Neutral")==0 &&
        std::strcmp(obs_data_get_string(defaults,"microphone"),"default")==0;
    obs_data_release(defaults);
    auto *props=obs_get_source_properties(id);
    if (!props) return false;
    auto *center=obs_properties_get(props,"center");
    auto *pose=obs_properties_get(props,"pose");
    const char *expected[]={"Default","Elegant","Confident","Bold","Cute","Focused","Playful"};
    bool poses=pose && obs_property_get_type(pose)==OBS_PROPERTY_LIST &&
        obs_property_list_item_count(pose)==sizeof(expected)/sizeof(*expected);
    for (size_t i=0; poses && i<obs_property_list_item_count(pose); ++i)
        poses=std::strcmp(obs_property_list_item_string(pose,i),expected[i])==0;
    const bool controls=poses && obs_properties_get(props,"camera") && obs_properties_get(props,"microphone") &&
        obs_properties_get(props,"model") && obs_properties_get(props,"resting_expression") &&
        center && obs_property_get_type(center)==OBS_PROPERTY_BUTTON;
    obs_properties_destroy(props);
    return valid && controls;
}

int main(int argc,char **argv)
{
    if ((argc!=3 && argc!=4) || !obs_startup("en-US",nullptr,nullptr)) return 2;
    if (!actor::isNetworkPath("//server/share/avatar.vrm") ||
        !actor::isNetworkPath(R"(\\server\share\avatar.vrm)") ||
        actor::isNetworkPath("C:/models/avatar.vrm")) return 3;
    if (argc==4) {
        auto staged=actor::openModel(argv[3]);
        if (!staged->temporary || actor::isNetworkPath(staged->file) ||
            actor::fs::file_size(staged->file)!=actor::fs::file_size(argv[3])) return 4;
        std::puts("Shared model staged locally");
    }
    obs_module_t *module=nullptr;
    const bool ok=obs_open_module(&module,argv[1],argv[2])==MODULE_SUCCESS &&
        obs_init_module(module) && verify();
    obs_shutdown();
    std::puts(ok ? "Video-only input and controls verified" : "Source contract failed");
    return ok ? 0 : 1;
}
