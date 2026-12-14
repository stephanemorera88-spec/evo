// Use the held_midi.cpp link command with plugin/test/web_assets.cpp as
// the source, the build-au libraries, and -o build-au/web_assets_test.
// Run from the repository root: build-au/web_assets_test build-au/web_assets
#include "WebAssets.h"
#include <filesystem>
#include <iostream>
#include <set>
#include <stdexcept>
#include <unistd.h>

namespace fs = std::filesystem;
using evo::WebAssets;
using juce::File;

static void check (bool condition, const char* failure)
{
    if (! condition) throw std::runtime_error (failure);
}

static void testManifest (const File& stage)
{
    const WebAssets assets (WebAssets::Roots { stage, stage, stage });
    const auto repo = File::getCurrentWorkingDirectory();
    const auto manifest = repo.getChildFile ("web/manifest.txt");
    check (manifest.hasIdenticalContentTo (stage.getChildFile ("manifest.txt")), "staged manifest mismatch");
    int urls = 0;
    std::set<juce::String> sources;
    for (const auto& line : juce::StringArray::fromLines (manifest.loadFileAsString()))
    {
        if (line.isEmpty() || line.startsWithChar ('#')) continue;
        const auto row = juce::StringArray::fromTokens (line, "|", "");
        const auto resource = assets.getResource ("/" + row[0] + "?v=1#test");
        check (resource && resource->mimeType == row[2], "incorrect MIME type or missing resource");
        juce::MemoryBlock expected;
        check (repo.getChildFile (row[1]).loadFileAsData (expected), "missing original source");
        check (expected.getSize() == resource->data.size()
               && std::memcmp (expected.getData(), resource->data.data(), expected.getSize()) == 0, "wrong bytes");
        sources.insert (row[1]);
        ++urls;
    }
    check (urls == 50 && sources.size() == 49, "unexpected manifest counts");
    check (assets.getResource ("/").value().mimeType == "text/html", "index missing");
    check (assets.getResource ("/web/assets/console/btn_active.webp").value().mimeType == "image/webp", "WebP");
    check (assets.getResource ("/creatures/alive/states.mp4").value().mimeType == "video/mp4", "MP4");
    check (! stage.getChildFile ("juce.js").exists() && stage.getChildFile ("web/juce.js").existsAsFile()
           && assets.getResource ("/juce.js").value().data == assets.getResource ("/web/juce.js").value().data, "alias duplicated");
    check (! assets.getResource ("/manifest.txt") && ! assets.getResource ("/../index.html"), "unlisted URL");
}

static void testFallback (const File& tmp)
{
    const auto roots = WebAssets::locations (tmp.getChildFile ("EVO.component/Contents/MacOS/EVO"),
        tmp.getChildFile ("Library"), tmp.getChildFile ("home/Library"), "1.2.3");
    check (roots[0] == tmp.getChildFile ("EVO.component/Contents/Resources/web")
           && roots[1] == tmp.getChildFile ("Library/Application Support/EVO/assets/1.2.3")
           && roots[2] == tmp.getChildFile ("home/Library/Application Support/EVO/assets/1.2.3"), "incorrect roots");
    check (! WebAssets (roots).getResource ("/"), "empty install");
    const auto selected = [&] {
        auto resource = WebAssets (roots).getResource ("/");
        check (resource && resource->data.size() == 1, "missing fallback");
        return std::to_integer<int> (resource->data.front());
    };
    const juce::String index ("index.html|index.html|text/html\n");
    for (int i : { 2, 1, 0 })
    {
        const auto& dir = roots[(size_t) i];
        check (dir.createDirectory().wasOk() && dir.getChildFile ("manifest.txt").replaceWithText (index)
               && dir.getChildFile ("index.html").replaceWithText (juce::String (i)), "fixture creation");
        check (selected() == '0' + i, "incorrect priority");
    }

    const auto local = roots[0].getChildFile ("manifest.txt");
    const WebAssets loaded (roots);
    const auto external = roots[1].getChildFile ("index.html");
    const juce::StringArray unsafe { external.getFullPathName(), "a/../index.html", "../escape", "~/file", "C:\\outside", "missing" };
    for (const auto& bad : unsafe)
    {
        check (local.replaceWithText (index + "bad|" + bad + "|text/plain\n"), "manifest update");
        check (selected() == '1', "invalid tree did not fall back");
    }
    check (loaded.getResource ("/").value().data.at (0) == std::byte { '0' }, "manifest re-read on request");
    const auto file = roots[0].getChildFile ("index.html");
    check (file.deleteFile() && ! loaded.getResource ("/"), "disappeared file was still served");
    fs::create_symlink (external.getFullPathName().toStdString(),
                        file.getFullPathName().toStdString());
    check (local.replaceWithText (index) && selected() == '1' && ! loaded.getResource ("/"), "symlink escape");
}

int main (int argc, char** argv)
{
    auto pattern = (fs::temp_directory_path() / "evo-web-XXXXXX").string();
    if (argc != 2 || ! mkdtemp (pattern.data())) return 1;
    int result = 0;
    try
    {
        testManifest (File::getCurrentWorkingDirectory().getChildFile (argv[1]));
        testFallback (File (juce::String::fromUTF8 (pattern.c_str())));
        std::cout << "PASS 50 URLs, 49 sources, MIME, alias, priority, fallback and containment\n";
    }
    catch (const std::exception& error) { std::cerr << error.what() << '\n'; result = 1; }
    fs::remove_all (pattern);
    return result;
}
