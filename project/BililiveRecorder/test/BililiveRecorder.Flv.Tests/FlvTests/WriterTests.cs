using System.IO;
using System.IO.Pipelines;
using System.Threading.Tasks;
using BililiveRecorder.Flv.Parser;
using BililiveRecorder.Flv.Writer;
using VerifyTests;
using VerifyXunit;
using Xunit;

namespace BililiveRecorder.Flv.Tests.FlvTests
{
    [UsesVerify]
    [ExpectationPath("FlvWriter")]
    public class WriterTests
    {
        [Theory]
        [Expectation("Output")]
        [SampleFileTestData("../data/flv/TestData/Flv", "*.flv")]
        public async Task ParserOutputIsCurrectAsync(string path)
        {
            var fullPath = SampleFileLoader.GetFullPath(path);

            var testRecyclableMemoryStreamProvider = new TestRecyclableMemoryStreamProvider();
            var reader = new FlvTagPipeReader(PipeReader.Create(File.OpenRead(fullPath)), testRecyclableMemoryStreamProvider, skipData: false, leaveOpen: false, logger: null);

            var msprovider = new MemoryStreamFlvTargetProvider();
            var writer = new FlvTagFileWriter(msprovider, testRecyclableMemoryStreamProvider, null);
            await writer.CreateNewFile();

            while (true)
            {
                var tag = await reader.ReadTagAsync(default).ConfigureAwait(false);
                if (tag is null) break;
                await writer.WriteTag(tag);
            }

            await Verifier.Verify(msprovider.Stream, extension: "flv").UseParameters(path);
        }

        [Fact]
        public async Task CreateNewFile_DiskFullPreservesHResultAndClosesCleanlyAsync()
        {
            const int diskFullHResult = unchecked((int)0x80070070);
            var target = new FaultStreamFlvTargetProvider(diskFullHResult);
            var writer = new FlvTagFileWriter(target, new TestRecyclableMemoryStreamProvider(), null);

            var error = await Assert.ThrowsAsync<IOException>(() => writer.CreateNewFile());

            Assert.Equal(diskFullHResult, error.HResult);
            Assert.True(writer.CloseCurrentFile());
            Assert.True(target.Stream.Disposed);
        }

        public class MemoryStreamFlvTargetProvider : IFlvWriterTargetProvider
        {
            public MemoryStream Stream { get; } = new MemoryStream();

            private bool flag = false;

            public Stream CreateAccompanyingTextLogStream() => throw new System.NotImplementedException();

            public (Stream stream, object? state) CreateOutputStream()
            {
                this.flag = !this.flag ? true : throw new System.InvalidOperationException();

                return (this.Stream, null);
            }
        }

        private sealed class FaultStreamFlvTargetProvider : IFlvWriterTargetProvider
        {
            public FaultStreamFlvTargetProvider(int hResult) => this.Stream = new DiskFullMemoryStream(hResult);

            public DiskFullMemoryStream Stream { get; }

            public Stream CreateAccompanyingTextLogStream() => throw new System.NotImplementedException();

            public (Stream stream, object? state) CreateOutputStream() => (this.Stream, null);
        }

        private sealed class DiskFullMemoryStream : MemoryStream
        {
            private readonly int hResult;

            public DiskFullMemoryStream(int hResult) => this.hResult = hResult;

            public bool Disposed { get; private set; }

            public override System.Threading.Tasks.Task WriteAsync(byte[] buffer, int offset, int count, System.Threading.CancellationToken cancellationToken) =>
                System.Threading.Tasks.Task.FromException(new IOException("Simulated disk full.", this.hResult));

            protected override void Dispose(bool disposing)
            {
                this.Disposed = true;
                base.Dispose(disposing);
            }
        }
    }
}
