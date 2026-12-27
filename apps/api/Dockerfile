# syntax=docker/dockerfile:1
# API .NET cho Render (ADR-0006). Build context: apps/api.
FROM mcr.microsoft.com/dotnet/sdk:10.0-noble AS build
WORKDIR /src
COPY global.json Directory.Build.props Directory.Packages.props ./
COPY src/LearnOps.Api/LearnOps.Api.csproj src/LearnOps.Api/
RUN dotnet restore src/LearnOps.Api -r linux-x64 -p:PublishReadyToRun=true
COPY src/LearnOps.Api/ src/LearnOps.Api/
# ReadyToRun: máy free 0,1 CPU, biên dịch sẵn để thức dậy nhanh hơn.
RUN dotnet publish src/LearnOps.Api -c Release -r linux-x64 --self-contained false --no-restore -p:PublishReadyToRun=true -o /app

# Bản "extra" có ICU và múi giờ: API cần cả hai cho tiếng Việt và ngày giờ Việt Nam. Không có shell, chạy bằng user thường.
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=10000 DOTNET_gcServer=0 DOTNET_EnableDiagnostics=0
EXPOSE 10000
USER $APP_UID
ENTRYPOINT ["dotnet", "LearnOps.Api.dll"]
