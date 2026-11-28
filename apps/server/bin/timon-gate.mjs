/**
 * `timon` is the old name missions still call. Outside a mission it does
 * nothing: the command is `robot`. Imported before anything reads a home.
 */
if (!process.env.TIMON_MISSION_ID && !process.env.NODE_TEST_CONTEXT) {
  console.error('timon works inside a RobotYard mission only. Outside one, run `robot`.');
  process.exit(1);
}
