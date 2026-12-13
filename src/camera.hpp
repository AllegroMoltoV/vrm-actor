#pragma once
#include <obs-module.h>
#include <media-io/video-scaler.h>
#define NOMINMAX
#include <windows.h>
#include <wincrypt.h>
#include <algorithm>
#include <string>
#include <vector>

class Camera {
    obs_source_t *device = nullptr;
    video_scaler_t *scaler = nullptr;
    video_scale_info src{}, dst{};
    std::vector<uint8_t> pixels;
    std::string encoded;
    std::string id;

    void convert(const obs_source_frame &frame, obs_data_t *event)
    {
        if (!frame.width || !frame.height) return;
        if (!scaler || src.width != frame.width || src.height != frame.height || src.format != frame.format) {
            if (scaler) video_scaler_destroy(scaler);
            scaler = nullptr;
            src = {frame.format,frame.width,frame.height,frame.full_range ? VIDEO_RANGE_FULL : VIDEO_RANGE_PARTIAL,VIDEO_CS_DEFAULT};
            const double scale = 320.0 / std::max(frame.width,frame.height);
            dst = {VIDEO_FORMAT_RGBA,std::max(1u,uint32_t(frame.width*scale)),std::max(1u,uint32_t(frame.height*scale)),
                   VIDEO_RANGE_FULL,VIDEO_CS_DEFAULT};
            if (video_scaler_create(&scaler,&dst,&src,VIDEO_SCALE_FAST_BILINEAR) != VIDEO_SCALER_SUCCESS) return;
            pixels.resize(dst.width*dst.height*4);
        }
        uint8_t *planes[MAX_AV_PLANES] = {pixels.data()};
        uint32_t stride[MAX_AV_PLANES] = {dst.width*4};
        if (!video_scaler_scale(scaler,planes,stride,frame.data,frame.linesize)) return;
        if (frame.flip)
            for (uint32_t y=0; y<dst.height/2; ++y)
                std::swap_ranges(pixels.data()+y*stride[0],pixels.data()+(y+1)*stride[0],pixels.data()+(dst.height-1-y)*stride[0]);
        DWORD size=DWORD(4*((pixels.size()+2)/3)+1);
        encoded.resize(size);
        if (!CryptBinaryToStringA(pixels.data(),DWORD(pixels.size()),CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF,encoded.data(),&size)) return;
        obs_data_set_string(event,"frame",encoded.c_str());
        obs_data_set_int(event,"width",dst.width);
        obs_data_set_int(event,"height",dst.height);
    }
public:
    void select(const std::string &name)
    {
        if (name==id) return;
        if (device) {
            obs_source_dec_showing(device);
            obs_source_release(device);
            device=nullptr;
        }
        id=name;
        if (id.empty()) return;
        auto *settings=obs_data_create();
        obs_data_set_string(settings,"video_device_id",id.c_str());
        obs_data_set_bool(settings,"deactivate_when_not_showing",true);
        device=obs_source_create_private("dshow_input","VRM Actor camera",settings);
        obs_data_release(settings);
        if (device) {
            obs_source_set_audio_mixers(device,0);
            obs_source_set_monitoring_type(device,OBS_MONITORING_TYPE_NONE);
            obs_source_inc_showing(device);
        }
    }
    void append(obs_data_t *event)
    {
        if (!device) return;
        auto *frame=obs_source_get_frame(device);
        if (!frame) return;
        convert(*frame,event);
        obs_source_release_frame(device,frame);
    }
    ~Camera()
    {
        select("");
        if (scaler) video_scaler_destroy(scaler);
    }
};
