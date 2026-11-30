using System;
using BililiveRecorder.Core.Config;
using BililiveRecorder.Core.Config.V3;
using Xunit;

namespace BililiveRecorder.Core.UnitTests.Config
{
    [CollectionDefinition("RuntimeCookie", DisableParallelization = true)]
    public sealed class RuntimeCookieCollection { }

    [Collection("RuntimeCookie")]
    public class RuntimeCookieTests
    {
        [Fact]
        public void RuntimeCookieOverridesLoadedConfigButIsNotSerialized()
        {
            const string secret = "SESSDATA=TEST-ONLY; bili_jct=TEST-ONLY";
            var original = Environment.GetEnvironmentVariable("BREC_COOKIE");
            try
            {
                Environment.SetEnvironmentVariable("BREC_COOKIE", secret);
                var config = ConfigParser.LoadJson(@"{""version"":3,""global"":{}}")!;
                Assert.Equal(secret, config.Global.Cookie);

                var json = ConfigParser.SaveJson(config);
                Assert.NotNull(json);
                Assert.DoesNotContain("TEST-ONLY", json);
                Assert.Equal(secret, config.Global.Cookie);
            }
            finally
            {
                Environment.SetEnvironmentVariable("BREC_COOKIE", original);
            }
        }

        [Fact]
        public void ConfiguredCookieStillSerializesWithoutRuntimeOverride()
        {
            var original = Environment.GetEnvironmentVariable("BREC_COOKIE");
            try
            {
                Environment.SetEnvironmentVariable("BREC_COOKIE", null);
                var config = new ConfigV3 { Global = new GlobalConfig { Cookie = "SESSDATA=LEGACY-CONFIG" } };
                var json = ConfigParser.SaveJson(config);
                Assert.NotNull(json);
                Assert.Contains("LEGACY-CONFIG", json);
            }
            finally
            {
                Environment.SetEnvironmentVariable("BREC_COOKIE", original);
            }
        }
    }
}
