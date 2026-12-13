#include "../src/expression.hpp"
using namespace actor;
constexpr auto available = [](Name n) { return n == "Neutral" || n == "Joy" || n == "Fun"; };
static_assert(resolve(initial, "", available) == "Neutral");
static_assert(resolve("Default", "Neutral", available) == "Default");
static_assert(resolve("Fun", "Joy", available) == "Joy");
static_assert(resolve("Fun", "", available) == "Fun");
static_assert(resolve("Fun", "Angry", available) == "Fun");
static_assert(resolve(initial, "", [](Name) { return false; }) == "Default");
