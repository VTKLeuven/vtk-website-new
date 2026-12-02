/**
 * Prints the live S3 configuration of the site, one value per line, for
 * scripts/site-backup.sh and scripts/site-restore.sh:
 *
 *   endpoint, access key, secret key, bucket, region, forcePathStyle
 *
 * It runs inside the web container (`docker exec -i ... node -`), because the
 * server itself has no node and because BETTER_AUTH_SECRET is right there by
 * definition. The row `s3.config` from the `Setting` table arrives in
 * S3_SETTING_JSON. Deliberately no dependencies: the image only carries what
 * Next traced.
 *
 * Same rules as getS3Config() in apps/web/lib/runtimeConfig.ts, with the cipher
 * from apps/web/lib/secrets.ts; apps/web/test/siteBackup.test.ts holds the two
 * together. One difference on purpose: a secret that does not decrypt is an
 * error here and not a silent fallback to the environment. That fallback could
 * point at another bucket, and then you back up the wrong one every night
 * without noticing.
 */
const { createDecipheriv, scryptSync } = require("node:crypto");

function decrypt(payload) {
  const master = process.env.BETTER_AUTH_SECRET;
  if (!master) throw new Error("BETTER_AUTH_SECRET is missing");
  const [version, iv, tag, data] = payload.split(":");
  if (version !== "v1" || !data) throw new Error("unknown secret format");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    scryptSync(master, "vtk-settings-enc-v1", 32),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

try {
  const env = process.env;
  const row = JSON.parse(env.S3_SETTING_JSON || "null") || {};
  const envPathStyle = env.S3_FORCE_PATH_STYLE !== "false";
  const complete = row.endpoint && row.accessKeyId && row.secretAccessKeyEnc && row.bucket;
  const config = complete
    ? [
        row.endpoint,
        row.accessKeyId,
        decrypt(row.secretAccessKeyEnc),
        row.bucket,
        row.region || env.S3_REGION || "fsn1",
        row.forcePathStyle ?? envPathStyle,
      ]
    : [
        env.S3_ENDPOINT,
        env.S3_ACCESS_KEY,
        env.S3_SECRET_KEY,
        env.S3_BUCKET,
        env.S3_REGION || "fsn1",
        envPathStyle,
      ];
  if (config.some((value) => value === undefined || value === "")) {
    throw new Error("no S3 storage configured, neither in Admin > IT nor in the environment");
  }
  process.stdout.write(config.join("\n") + "\n");
} catch (error) {
  process.stderr.write(`s3-config: ${error.message}\n`);
  process.exitCode = 1;
}
