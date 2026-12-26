-- SVIP display names (artwork reads SVIP1..SVIP7). Only rows still on the old default label are renamed; admin-edited names are kept.
UPDATE sip_levels SET tag_name = 'SVIP ' || level, updated_at = now() WHERE tag_name = 'SIP ' || level;
