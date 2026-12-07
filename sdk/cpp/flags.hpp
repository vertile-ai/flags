#pragma once
#include <curl/curl.h>
#include <json-c/json.h>
#include <cstdlib>
#include <memory>
#include <string>

namespace vertile {
// Call from a worker thread, outside the render loop.
inline bool flag(const std::string& key, bool fallback) {
    const auto endpoint = std::getenv("OFREP_ENDPOINT");
    const auto token = std::getenv("VERTILE_FLAGS_KEY");
    if (!endpoint || !token || key.empty() ||
        key.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789.-") != std::string::npos)
        return fallback;
    std::unique_ptr<CURL, decltype(&curl_easy_cleanup)> http(curl_easy_init(), curl_easy_cleanup);
    if (!http) return fallback;
    const std::string url = std::string(endpoint) + "/ofrep/v1/evaluate/flags/" + key;
    const std::string auth = std::string("Authorization: Bearer ") + token;
    std::unique_ptr<curl_slist, decltype(&curl_slist_free_all)> headers(
        curl_slist_append(nullptr, "Content-Type: application/json"), curl_slist_free_all);
    if (!headers || !curl_slist_append(headers.get(), auth.c_str())) return fallback;
    std::string body;
    curl_easy_setopt(http.get(), CURLOPT_URL, url.c_str());
    curl_easy_setopt(http.get(), CURLOPT_TIMEOUT_MS, 500L);
    curl_easy_setopt(http.get(), CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(http.get(), CURLOPT_HTTPHEADER, headers.get());
    curl_easy_setopt(http.get(), CURLOPT_POSTFIELDS, R"({"context":{"targetingKey":"service"}})");
    curl_easy_setopt(http.get(), CURLOPT_WRITEDATA, &body);
    curl_easy_setopt(http.get(), CURLOPT_WRITEFUNCTION,
        +[](char* bytes, size_t size, size_t count, void* dest) -> size_t {
            auto& out = *static_cast<std::string*>(dest);
            if (size != 1 || count > 65536 - out.size()) return 0;
            out.append(bytes, count);
            return count;
        });
    long status = 0;
    if (curl_easy_perform(http.get()) != CURLE_OK ||
        curl_easy_getinfo(http.get(), CURLINFO_RESPONSE_CODE, &status) != CURLE_OK ||
        status != 200) return fallback;
    std::unique_ptr<json_object, decltype(&json_object_put)> result(
        json_tokener_parse(body.c_str()), json_object_put);
    json_object* value = nullptr;
    if (!result || !json_object_object_get_ex(result.get(), "value", &value) ||
        !json_object_is_type(value, json_type_boolean)) return fallback;
    return json_object_get_boolean(value);
}
} // namespace vertile
