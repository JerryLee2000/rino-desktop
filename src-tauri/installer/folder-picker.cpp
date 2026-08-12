#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shobjidl.h>

namespace {

constexpr wchar_t kRegistryPath[] = L"Software\\Rino\\Installer";
constexpr wchar_t kRegistryValue[] = L"SelectedDirectory";

void save_selected_directory(const wchar_t* path) {
  HKEY key = nullptr;
  if (RegCreateKeyExW(
          HKEY_CURRENT_USER,
          kRegistryPath,
          0,
          nullptr,
          REG_OPTION_NON_VOLATILE,
          KEY_SET_VALUE,
          nullptr,
          &key,
          nullptr) != ERROR_SUCCESS) {
    return;
  }

  const DWORD bytes =
      static_cast<DWORD>((wcslen(path) + 1) * sizeof(wchar_t));
  RegSetValueExW(
      key,
      kRegistryValue,
      0,
      REG_SZ,
      reinterpret_cast<const BYTE*>(path),
      bytes);
  RegCloseKey(key);
}

}  // namespace

int WINAPI wWinMain(
    HINSTANCE,
    HINSTANCE,
    PWSTR,
    int) {
  const HRESULT initialized =
      CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
  if (FAILED(initialized)) {
    return 10;
  }

  int result_code = 1;
  IFileOpenDialog* dialog = nullptr;
  HRESULT result =
      CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER,
                       IID_PPV_ARGS(&dialog));

  if (SUCCEEDED(result)) {
    FILEOPENDIALOGOPTIONS options = 0;
    if (SUCCEEDED(dialog->GetOptions(&options))) {
      dialog->SetOptions(
          options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
    }
    dialog->SetTitle(L"选择 Rino 安装目录");

    int argument_count = 0;
    LPWSTR* arguments = CommandLineToArgvW(GetCommandLineW(), &argument_count);
    if (arguments != nullptr && argument_count > 1 && arguments[1][0] != L'\0') {
      IShellItem* initial_folder = nullptr;
      if (SUCCEEDED(SHCreateItemFromParsingName(
              arguments[1], nullptr, IID_PPV_ARGS(&initial_folder)))) {
        dialog->SetFolder(initial_folder);
        initial_folder->Release();
      }
    }
    if (arguments != nullptr) {
      LocalFree(arguments);
    }

    result = dialog->Show(nullptr);
    if (SUCCEEDED(result)) {
      IShellItem* selected = nullptr;
      if (SUCCEEDED(dialog->GetResult(&selected))) {
        PWSTR path = nullptr;
        if (SUCCEEDED(selected->GetDisplayName(SIGDN_FILESYSPATH, &path))) {
          save_selected_directory(path);
          CoTaskMemFree(path);
          result_code = 0;
        }
        selected->Release();
      }
    } else if (result == HRESULT_FROM_WIN32(ERROR_CANCELLED)) {
      result_code = 2;
    } else {
      result_code = 11;
    }

    dialog->Release();
  } else {
    result_code = 12;
  }

  CoUninitialize();
  return result_code;
}
