#pragma once

#include <juce_gui_extra/juce_gui_extra.h>
#include <array>
#include <cstring>
#include <map>

namespace evo
{
// Owned by the editor. Select one complete tree at startup so a partial
// installation cannot mix modules from different builds of the page.
class WebAssets
{
    using File = juce::File;
    using String = juce::String;
    using Resource = juce::WebBrowserComponent::Resource;
    struct Entry { File file; String mime; };
    using Index = std::map<String, Entry>;

public:
    using Roots = std::array<File, 3>;

    static Roots locations (const File& executable, const File& systemLibrary,
                            const File& userLibrary, const String& version)
    {
        const auto suffix = "Application Support/EVO/assets/" + version;
        return { executable.getParentDirectory().getParentDirectory().getChildFile ("Resources/web"),
                 systemLibrary.getChildFile (suffix), userLibrary.getChildFile (suffix) };
    }

    explicit WebAssets (const String& version)
        : WebAssets (locations (File::getSpecialLocation (File::currentExecutableFile),
                                File::getSpecialLocation (File::commonApplicationDataDirectory),
                                File::getSpecialLocation (File::userApplicationDataDirectory), version)) {}

    explicit WebAssets (const Roots& candidates)
    {
        for (const auto& candidate : candidates)
        {
            auto index = readManifest (candidate);
            if (! index.contains ("index.html")) continue;
            root = candidate;
            entries = std::move (index);
            break;
        }
    }

    std::optional<Resource> getResource (const String& url) const
    {
        auto path = url.upToFirstOccurrenceOf ("?", false, false).upToFirstOccurrenceOf ("#", false, false);
        if (path.startsWithChar ('/')) path = path.substring (1);
        const auto it = entries.find (path.isEmpty() ? String ("index.html") : path);
        if (it == entries.end()) return std::nullopt;
        const auto& entry = it->second;
        juce::MemoryBlock bytes;
        if (! inside (root, entry.file) || ! entry.file.loadFileAsData (bytes)) return std::nullopt;
        std::vector<std::byte> data (bytes.getSize());
        if (! data.empty()) std::memcpy (data.data(), bytes.getData(), data.size());
        return Resource { std::move (data), entry.mime };
    }

private:
    static bool inside (const File& directory, const File& file)
    {
        if (! file.isAChildOf (directory) || ! file.existsAsFile()) return false;
        // isAChildOf is lexical. Reject links below the selected root,
        // including ones substituted after the manifest was read.
        for (auto item = file; item != directory; item = item.getParentDirectory())
            if (item.isSymbolicLink()) return false;
        return true;
    }

    static bool relative (const String& path)
    {
        return path.isNotEmpty() && ! File::isAbsolutePath (path) && ! path.startsWithChar ('~')
            && ! path.contains ("..") && ! path.containsAnyOf ("\\:");
    }

    static Index readManifest (const File& directory)
    {
        const auto manifest = directory.getChildFile ("manifest.txt");
        if (! inside (directory, manifest)) return {};
        Index index;
        for (const auto& raw : juce::StringArray::fromLines (manifest.loadFileAsString()))
        {
            const auto line = raw.trim();
            if (line.isEmpty() || line.startsWithChar ('#')) continue;
            const auto parts = juce::StringArray::fromTokens (line, "|", "");
            if (parts.size() != 3 || ! relative (parts[0]) || ! relative (parts[1]) || parts[2].isEmpty())
                return {};
            const auto file = directory.getChildFile (parts[1]);
            if (! inside (directory, file) || ! index.emplace (parts[0], Entry { file, parts[2] }).second)
                return {};
        }
        return index;
    }

    File root;
    Index entries;
};
}
