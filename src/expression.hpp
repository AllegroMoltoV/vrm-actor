#pragma once
#include <string_view>

namespace actor {
using Name = std::string_view;
inline constexpr Name initial = "Neutral";
inline constexpr Name expressions[] = {"Default", initial, "Joy", "Fun", "Angry", "Sorrow", "Surprised"};

// Default preserves the authored mesh weights. Neutral is a VRM blend shape.
template<class Available>
constexpr Name resolve(Name resting, Name tracked, Available available)
{
    if (!tracked.empty() && tracked != initial && tracked != "Default" && available(tracked))
        return tracked;
    if (resting != "Default" && available(resting))
        return resting;
    return "Default";
}
}
