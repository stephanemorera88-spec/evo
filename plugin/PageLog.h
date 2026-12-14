#pragma once

#include <cstddef>
#include <filesystem>
#include <fstream>
#include <string>
#include <string_view>

namespace evo
{
inline constexpr std::size_t pageLogLimit = 256 * 1024;

// Called from the editor's message thread only. Each generation is bounded
// in UTF-8 bytes, including the timestamp and trailing newline.
inline bool appendPageLog (const std::filesystem::path& file, std::string_view line)
{
    namespace fs = std::filesystem;
    std::error_code error;
    fs::create_directories (file.parent_path(), error);
    if (error) return false;

    auto tail = [] (std::string_view text) {
        text.remove_prefix (text.size() - pageLogLimit);
        while (! text.empty() && (static_cast<unsigned char> (text.front()) & 0xc0) == 0x80)
            text.remove_prefix (1);
        return text;
    };
    if (line.size() > pageLogLimit) line = tail (line);

    auto write = [] (const fs::path& path, std::string_view bytes, auto mode) {
        std::ofstream output (path, std::ios::binary | mode);
        output.write (bytes.data(), static_cast<std::streamsize> (bytes.size()));
        output.close();
        return output.good();
    };

    const auto status = fs::symlink_status (file, error);
    if (status.type() == fs::file_type::not_found) return write (file, line, std::ios::app);
    if (error || ! fs::is_regular_file (status)) return false;
    const auto size = fs::file_size (file, error);
    if (error) return false;
    if (size <= pageLogLimit - line.size()) return write (file, line, std::ios::app);

    auto backup = file;
    backup += ".1";
    if (size > pageLogLimit)
    {
        // Migrate an old uncapped log without reading the entire file or
        // dropping the original until its newest lines have been saved.
        std::ifstream input (file, std::ios::binary);
        std::string recent (pageLogLimit + 1, '\0');
        input.seekg (-static_cast<std::streamoff> (recent.size()), std::ios::end);
        if (! input.read (recent.data(), static_cast<std::streamsize> (recent.size()))) return false;
        const auto newline = recent.find ('\n');
        const auto keep = newline < recent.size() - 1 ? std::string_view (recent).substr (newline + 1) : tail (recent);
        const auto oldBackup = fs::symlink_status (backup, error);
        if (oldBackup.type() != fs::file_type::not_found && (error || ! fs::is_regular_file (oldBackup))) return false;
        if (! write (backup, keep, std::ios::trunc)) return false;
        return write (file, line, std::ios::trunc);
    }

    // Rename replaces the previous backup atomically on macOS. If rotation
    // fails, leave the current file intact and report failure to the page.
    fs::rename (file, backup, error);
    return ! error && write (file, line, std::ios::app);
}
}
