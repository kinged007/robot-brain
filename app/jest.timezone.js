// A fixed zone with daylight saving, so that tests do not depend on the machine.
module.exports = () => {
  process.env.TZ = 'Europe/London';
};
