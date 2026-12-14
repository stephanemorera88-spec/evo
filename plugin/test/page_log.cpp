// clang++ -std=c++20 -Iplugin plugin/test/page_log.cpp -o build-au/page_log_test && build-au/page_log_test
#include "PageLog.h"
#include <unistd.h>
#include <iostream>
#include <stdexcept>

namespace fs = std::filesystem;

static void check (bool ok, const char* message)
{
    if (! ok) throw std::runtime_error (message);
}

static std::string contents (const fs::path& file)
{
    std::ifstream input (file, std::ios::binary);
    check (input.is_open(), "cannot read log");
    return { std::istreambuf_iterator<char> (input), {} };
}

int main()
{
    auto pattern = (fs::temp_directory_path() / "evo-page-log-XXXXXX").string();
    if (! mkdtemp (pattern.data())) return 1;
    const fs::path root (pattern);
    int result = 0;
    try
    {
        const auto log = root / "missing" / "page.log";
        const auto backup = root / "missing" / "page.log.1";
        constexpr auto limit = evo::pageLogLimit;
        check (limit == 256 * 1024, "unexpected cap");
        std::string current, previous;
        int rotations = 0;
        for (int i = 0; i < 500; ++i)
        {
            const auto line = std::to_string (i) + " café 🎵 " + std::string (2056, 'a') + "\n";
            check (evo::appendPageLog (log, line), "append failed");
            if (current.size() + line.size() > limit)
            {
                ++rotations;
                previous = current;
                current.clear();
                check (contents (backup) == previous, "backup split or lost a line");
            }
            current += line;
            check (fs::file_size (log) == current.size(), "incorrect byte count");
            check (current.size() + previous.size() <= limit * 2, "logs exceeded budget");
        }
        check (rotations >= 3 && contents (log) == current, "newest entries missing");
        check (! fs::exists (log.string() + ".2"), "unbounded backups");

        // Upgrade from a large uncapped file. Keep recent complete lines.
        std::ofstream (log) << std::string (limit * 3, 'x') << "\nlatest old entry\n";
        check (evo::appendPageLog (log, "new entry\n"), "legacy rotation failed");
        check (contents (backup) == "latest old entry\n" && contents (log) == "new entry\n", "legacy tail lost");

        // The cut starts inside a multi-byte code point.
        const auto huge = "🎵" + std::string (limit - 2, 'z') + "\n";
        check (evo::appendPageLog (log, huge), "oversized line rejected");
        check (contents (log) == huge.substr (4), "invalid UTF-8 after clipping");
        check (contents (backup) == "new entry\n", "oversized line discarded previous log");
        check (evo::appendPageLog (log, "\n") && fs::file_size (log) == limit, "rotated at exact cap");

        fs::remove (backup);
        fs::create_directory (backup);
        check (! evo::appendPageLog (log, "blocked\n"), "rotation error ignored");
        check (fs::file_size (log) == limit && fs::is_directory (backup), "rotation failure damaged files");
        check (! evo::appendPageLog (log / "blocked", "entry\n"), "directory error ignored");
        fs::remove (backup);
        check (evo::appendPageLog (log, "recovered\n"), "rotation did not recover");
        check (fs::file_size (backup) == limit && contents (log) == "recovered\n", "lost latest line after recovery");
        std::cout << "PASS page log: " << rotations << " rotations, legacy migration, UTF-8 and error handling\n";
    }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; result = 1; }
    fs::remove_all (root);
    return result;
}
