CREATE VIRTUAL TABLE memory_rules_fts USING fts5(
  text,
  content='memory_rules',
  content_rowid='id'
);
--> statement-breakpoint
CREATE VIRTUAL TABLE mission_search_fts USING fts5(
  text,
  content='mission_search',
  content_rowid='id'
);
--> statement-breakpoint
CREATE TRIGGER memory_rules_ad AFTER DELETE ON memory_rules BEGIN
  INSERT INTO memory_rules_fts(memory_rules_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
--> statement-breakpoint
CREATE TRIGGER memory_rules_ai AFTER INSERT ON memory_rules BEGIN
  INSERT INTO memory_rules_fts(rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER memory_rules_au AFTER UPDATE ON memory_rules BEGIN
  INSERT INTO memory_rules_fts(memory_rules_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO memory_rules_fts(rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER mission_search_ad AFTER DELETE ON mission_search BEGIN
  INSERT INTO mission_search_fts(mission_search_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
--> statement-breakpoint
CREATE TRIGGER mission_search_ai AFTER INSERT ON mission_search BEGIN
  INSERT INTO mission_search_fts(rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER mission_search_au AFTER UPDATE ON mission_search BEGIN
  INSERT INTO mission_search_fts(mission_search_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO mission_search_fts(rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER mission_stats_on_event AFTER INSERT ON events BEGIN
  UPDATE mission_stats SET
    event_count = event_count + 1,
    last_event_at = CASE WHEN last_event_at IS NULL OR new.timestamp > last_event_at
                         THEN new.timestamp ELSE last_event_at END,
    last_result_id = CASE WHEN new.type = 'result' AND NOT (CASE WHEN json_valid(new.payload) THEN json_type(new.payload, '$.timon_steered') IS 'true' ELSE 0 END)
                          THEN new.id ELSE last_result_id END,
    last_user_id = CASE WHEN new.type = 'user' THEN new.id ELSE last_user_id END,
    last_result_model = CASE WHEN new.type = 'result' THEN CASE WHEN json_valid(new.payload) AND json_type(new.payload) = 'object' THEN
      CASE
        WHEN json_type(new.payload, '$.model') IS NOT NULL AND json_type(new.payload, '$.model') <> 'null' THEN
          CASE WHEN json_type(new.payload, '$.model') = 'text' THEN NULLIF(json_extract(new.payload, '$.model'), '') END
        WHEN json_type(new.payload, '$.modelID') = 'text' THEN NULLIF(json_extract(new.payload, '$.modelID'), '')
      END
    END
                             ELSE last_result_model END
  WHERE mission_id = new.mission_id;
END;
--> statement-breakpoint
CREATE TRIGGER mission_stats_on_mission AFTER INSERT ON missions BEGIN
  INSERT OR IGNORE INTO mission_stats (mission_id) VALUES (new.id);
END;
--> statement-breakpoint
CREATE TRIGGER tasks_blocked_reason_code_follows
AFTER UPDATE OF blocked_reason ON tasks
WHEN NEW.blocked_reason IS NOT OLD.blocked_reason
  AND NEW.blocked_reason_code IS OLD.blocked_reason_code
  AND NEW.blocked_reason_code IS NOT NULL
BEGIN
  UPDATE tasks SET blocked_reason_code = NULL WHERE id = NEW.id;
END;
