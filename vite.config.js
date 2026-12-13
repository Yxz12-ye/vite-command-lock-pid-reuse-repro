export default {
  server: {
    // any port: the duplicate-process check runs in configureServer, before listen(),
    // so the port is irrelevant to this bug
    port: 5199,
  },
}