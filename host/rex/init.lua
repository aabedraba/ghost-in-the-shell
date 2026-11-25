-- The init.lua of Rex on the Mac. Link it into place:
--
--   ln -sf ~/github/aabedraba/ghost-in-the-shell/host/rex/init.lua ~/.config/rex/init.lua

-- Rex configuration. Migrated from Ghostty: no key bindings to carry over.

rex.host{
  label = "remote-dev",
  endpoint = "https://remote-dev.unikraft.ts.net",
}
