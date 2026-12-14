#pragma once
#include <filesystem>
#include <future>
#include <memory>
#include <system_error>
#include <util/platform.h>

namespace actor {
namespace fs=std::filesystem;
struct Model {
    fs::path file;
    bool temporary=false;
    std::string path;
    ~Model()
    {
        if (temporary) {
            std::error_code error;
            fs::remove(file,error);
        }
    }
};

inline bool isNetworkPath(fs::path path)
{
    // OBS saves UNC paths with forward slashes even on Windows.
    return path.make_preferred().native().rfind(L"\\\\",0)==0;
}

// OBS Browser accepts local files. Stage network models off the graphics thread.
inline std::shared_ptr<Model> openModel(const std::string &name)
{
    auto model=std::make_shared<Model>();
    const auto original=fs::u8path(name);
    auto ext=original.extension().wstring();
    if (_wcsicmp(ext.c_str(),L".vrm") || !original.is_absolute()) return model;
    if (isNetworkPath(original)) {
        char *uuid=os_generate_uuid();
        std::string unique=uuid;
        bfree(uuid);
        model->file=fs::temp_directory_path()/("vrm-actor-"+unique+".vrm");
        fs::copy_file(original,model->file);
        model->temporary=true;
    } else {
        model->file=original;
    }
    const auto utf8=model->file.generic_u8string();
    model->path=reinterpret_cast<const char *>(utf8.c_str());
    return model;
}
}
