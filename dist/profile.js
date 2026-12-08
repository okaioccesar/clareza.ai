(() => {
  const dialog=$('#profile-dialog'),form=$('#profile-form'),avatar=$('#profile-open'),preview=$('#profile-preview');
  let owner=null,version=0,photoPath='',pending=null,objectURL='',renderVersion=0;
  const photoURL=value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch{return '';}};
  function paint(target,url,initials='EU'){
    target.replaceChildren(document.createTextNode(initials));
    if(!url)return;
    const img=document.createElement('img');img.alt='';img.referrerPolicy='no-referrer';
    img.onerror=()=>{img.remove();if(target===preview)$('#profile-message').textContent='Não foi possível abrir essa imagem. Escolha um arquivo ou outro link.';};img.src=url;target.append(img);
  }
  async function display(user){
    const current=++renderVersion,meta=user?.user_metadata||{},name=meta.display_name||meta.full_name||user?.email||'EU';
    const initials=name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
    let url=photoURL(meta.profile_photo??meta.avatar_url??'');
    if(meta.profile_photo_path){try{url=await ClarezaAccount.photo(meta.profile_photo_path);}catch{url='';}}
    if(current!==renderVersion)return;paint(avatar,url,initials);
    if(dialog.open&&!pending)paint(preview,url,initials);
  }
  function clearFile(){if(objectURL)URL.revokeObjectURL(objectURL);objectURL='';pending=null;$('#profile-file').value='';}
  document.addEventListener('clareza:profile',event=>display(event.detail));
  $('#profile-file').onchange=()=>{
    const file=$('#profile-file').files[0];if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2097152){$('#profile-message').textContent='Escolha JPG, PNG ou WebP de até 2 MB.';$('#profile-file').value='';return;}
    clearFile();pending=file;objectURL=URL.createObjectURL(file);paint(preview,objectURL);$('#profile-message').textContent='Foto selecionada. Salve para confirmar.';
  };
  $('#profile-remove').onclick=()=>{clearFile();photoPath='';$('#profile-photo').value='';paint(preview,'');};
  $('#profile-photo').oninput=()=>{clearFile();photoPath='';paint(preview,photoURL($('#profile-photo').value));};
  avatar.onclick=async()=>{
    const current=++version;clearFile();dialog.showModal();form.reset();paint(preview,'');$('#profile-message').textContent='Carregando perfil…';$('#profile-save').disabled=true;
    try{const user=await ClarezaAccount.profile();if(current!==version)return;if(!user)throw Error('Entre na sua conta para editar o perfil.');owner=user.id;const meta=user.user_metadata||{};photoPath=meta.profile_photo_path||'';
      $('#profile-display-name').value=meta.display_name||meta.full_name||'';$('#profile-bio').value=meta.bio||'';$('#profile-photo').value=meta.profile_photo??meta.avatar_url??'';
      display(user);$('#profile-message').textContent='';$('#profile-save').disabled=false;$('#profile-display-name').focus();
    }catch(error){if(current===version)$('#profile-message').textContent=error.message;}
  };
  form.onsubmit=async event=>{
    event.preventDefault();if($('#profile-save').disabled)return;
    const name=$('#profile-display-name').value.trim(),photo=$('#profile-photo').value.trim();
    if(!name){$('#profile-message').textContent='Preencha seu nome.';return;}
    if(photo&&!photoURL(photo)){$('#profile-message').textContent='Use um link HTTPS válido para a foto.';return;}
    const current=version;let uploaded='';$('#profile-save').disabled=true;$('#profile-message').textContent='Salvando…';
    try{const user=await ClarezaAccount.profile();if(current!==version||user?.id!==owner)return;
      const oldPath=user.user_metadata?.profile_photo_path;
      if(pending)uploaded=await ClarezaAccount.uploadPhoto(pending);
      if(current!==version)return;
      const path=uploaded||photoPath;
      const saved=await ClarezaAccount.saveProfile({display_name:name,bio:$('#profile-bio').value.trim(),profile_photo:path?'':photo,profile_photo_path:path});
      uploaded='';if(current!==version)return;photoPath=path;clearFile();display(saved);$('#profile-message').textContent='Perfil salvo na sua conta.';
      if(oldPath&&oldPath!==path)ClarezaAccount.removePhoto(oldPath).catch(()=>{});
    }catch(error){if(uploaded)ClarezaAccount.removePhoto(uploaded).catch(()=>{});if(current===version)$('#profile-message').textContent=error.message;}
    finally{if(current===version)$('#profile-save').disabled=false;}
  };
  document.addEventListener('clareza:workspace-locked',()=>{version++;owner=null;clearFile();dialog.close();form.reset();display(null);});
})();
