(function(){
  var el=document.getElementById('auction-map');
  if(!el) return;
  var wrap=document.getElementById('map-wrap');
  var status=document.getElementById('map-status');
  var HOME=wrap&&wrap.getAttribute('data-home')==='1';
  var CALC=(HOME?'':'../')+'tools/auction-calculator/';
  var areaCircle=null;
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function fallback(msg){wrap.hidden=false; if(el) el.hidden=true; status.textContent=msg; status.hidden=false;}
  if(!window.L){fallback('The map could not be loaded. All auction houses are listed below.');return;}
  var houses;
  try{houses=JSON.parse(document.getElementById('map-data').textContent);}catch(err){fallback('The map data could not be loaded. All auction houses are listed below.');return;}
  try{
    wrap.hidden=false;
    var map=L.map(el,HOME?{scrollWheelZoom:false,zoomSnap:.25}:{scrollWheelZoom:false}).setView([45.5,-119.5],6);
    window.ssMapView=function(){var c=map.getCenter();return {lat:c.lat,lng:c.lng,zoom:map.getZoom()};};
    function restoreView(v){if(v&&typeof v.lat==='number'&&typeof v.lng==='number'&&typeof v.zoom==='number'){setTimeout(function(){map.setView([v.lat,v.lng],v.zoom);},150);}}
    if(window.__ssPendingMapView){restoreView(window.__ssPendingMapView);window.__ssPendingMapView=null;}
    document.addEventListener('ss:restoremapview',function(e){if(e.detail)restoreView(e.detail);});
    var tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:18,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    });
    var tileErrors=0, loaded=0;
    tiles.on('tileload',function(){loaded++; if(tileErrors<3) status.hidden=true;});
    tiles.on('tileerror',function(){
      tileErrors++;
      if(tileErrors>=1){status.textContent='Some map tiles could not be loaded. Pins and the table below are still available.';status.hidden=false;}
    });
    tiles.addTo(map);
    var cluster;
    if(L.markerClusterGroup){
      cluster=L.markerClusterGroup({maxClusterRadius:45,showCoverageOnHover:false,spiderfyOnMaxZoom:true,
        iconCreateFunction:function(c){
          var icon=L.MarkerClusterGroup.prototype._defaultIconCreateFunction.call(c,c);
          if(window.ssFollow&&c.getAllChildMarkers().some(function(m){return window.ssFollow.isFollowed(m.houseId);})){
            icon.options.className+=' cluster-followed';
          }
          return icon;
        }});
    }else{
      cluster=L.layerGroup();
    }
    map.addLayer(cluster);
    var markers=houses.map(function(h,i){
      if(typeof h.lat!=='number'||typeof h.lng!=='number') return null;
      var approx=h.location_precision==='city';
      var city=h.city.split(' (')[0];
      var g='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(h.name+' '+city);
      var premium=h.verified?esc(h.premium):esc(h.premium);
      var html='<div class="map-pop"><strong>'+esc(h.name)+'</strong><br>'+esc(h.city)+', '+esc(h.state)+
        (approx?'<br><em>Approximate location: city center</em>':'<br>'+esc(h.street_address))+
        '<br><b>Buyer\'s premium:</b> '+premium+
        '<br><b>Platforms:</b> '+esc(h.platforms.join(', '))+
        '<div class="map-pop-links"><a href="'+esc(h.website)+'" target="_blank" rel="nofollow noopener">Visit website</a>'+
        '<a href="'+CALC+'">Max-bid calculator</a>'+

        '<a href="'+esc(g)+'" target="_blank" rel="noopener">Open in Google Maps</a></div>'+
        (window.ssFollow?window.ssFollow.linkHtml(h.id,h.name):'<a class="follow-link" href="../alerts/?house='+encodeURIComponent(h.id||'')+'">Follow</a>')+'</div>';
      var followed=!!(window.ssFollow&&window.ssFollow.isFollowed(h.id));
      var icon=L.divIcon({className:'pin-wrap',html:'<span class="pin'+(approx?' pin-approx':'')+(followed?' pin-followed':'')+'">'+(followed?'★':'')+'</span>',iconSize:[26,30],iconAnchor:[13,16],popupAnchor:[0,-14]});
      var m=L.marker([h.lat,h.lng],{icon:icon,title:h.name+(approx?' (approximate location)':''),alt:h.name});
      m.bindPopup(html,{maxWidth:260,minWidth:200});
      m.houseId=h.id;
      m.on('popupopen',function(){if(window.ssFollow&&window.ssFollow.render)window.ssFollow.render();});
      return m;
    });
    // Simple offsets if the clustering plugin is unavailable.
    if(!L.markerClusterGroup){
      var seen={};
      markers.forEach(function(m){if(!m)return;var ll=m.getLatLng(),k=ll.lat.toFixed(3)+','+ll.lng.toFixed(3);var n=seen[k]||0;seen[k]=n+1;if(n)m.setLatLng([ll.lat+0.004*Math.sin(n*2.4),ll.lng+0.004*Math.cos(n*2.4)]);});
    }
    function update(){
      var rows=document.querySelectorAll('#dir tbody tr'), visible=[], pts=[];
      var view=HOME?(window.homeMap||{}):null;
      markers.forEach(function(m,i){
        if(!m)return;
        var show=HOME?(!view.ids||view.ids.indexOf(m.houseId)>-1):(rows[i]&&!rows[i].hidden);
        if(show){visible.push(m);pts.push(m.getLatLng());}
      });
      map.closePopup();
      if(cluster.clearLayers) cluster.clearLayers();
      visible.forEach(function(m){cluster.addLayer(m);});
      map.invalidateSize();
      if(HOME){
        if(areaCircle){map.removeLayer(areaCircle);areaCircle=null;}
        if(view.center){
          var c=[view.center.lat,view.center.lng];
          areaCircle=L.layerGroup([L.circleMarker(c,{radius:7,color:'#fff',weight:2,fillColor:'#dc143c',fillOpacity:1}).bindTooltip('Search location')]).addTo(map);
          var bounds=L.latLngBounds([c]);
          if(view.radius){
            var ring=L.circle(c,{radius:view.radius*1609.344,color:'#002868',weight:1.5,fillOpacity:.05,interactive:false});
            areaCircle.addLayer(ring);bounds.extend(ring.getBounds());
          }else pts.forEach(function(p){bounds.extend(p);});
          map.fitBounds(bounds,{padding:[28,28],maxZoom:13,animate:false});
          return;
        }
      }
      if(pts.length===1) map.setView(pts[0],houses[markers.indexOf(visible[0])].location_precision==='city'?11:13);
      else if(pts.length>1) map.fitBounds(L.latLngBounds(pts),{padding:[36,36],maxZoom:13});
    }
    document.addEventListener('followchange',function(){
      markers.forEach(function(m,i){
        if(!m)return;
        var on=!!(window.ssFollow&&window.ssFollow.isFollowed(houses[i].id));
        var icon=m._icon&&m._icon.querySelector('.pin');
        if(icon){icon.classList.toggle('pin-followed',on);icon.textContent=on?'★':'';}
        var h=houses[i];
        var html='<span class="pin'+(h.location_precision==='city'?' pin-approx':'')+(on?' pin-followed':'')+'">'+(on?'★':'')+'</span>';
        m.options.icon.options.html=html;
        var title=h.name+(h.location_precision==='city'?' (approximate location)':'')+(on?', followed or saved for alerts':'');
        m.options.title=title;
        if(m._icon){m._icon.title=title;m._icon.setAttribute('aria-label',title);}
      });
      if(cluster.eachLayer)cluster.eachLayer(function(){});
      if(map.getContainer()){
        [].slice.call(map.getContainer().querySelectorAll('.marker-cluster')).forEach(function(node){
          node.classList.remove('cluster-followed');
        });
      }
      syncClusters();
    });
    function syncClusters(){
      if(!L.markerClusterGroup)return;
      // Find clusters currently displayed and mark those containing a followed house.
      var seen=[];
      markers.forEach(function(m){
        if(!m||!m.houseId||!window.ssFollow||!window.ssFollow.isFollowed(m.houseId))return;
        var c=m.__parent;
        if(!c)return;
        while(c.__parent&&!(c._icon&&document.body.contains(c._icon)))c=c.__parent;
        if(c._icon&&c.getAllChildMarkers)c._icon.classList.add('cluster-followed');
      });
    }
    cluster.on&&cluster.on('animationend',function(){if(document.getElementById('auction-map')){syncClustersIfReady();}});
    function syncClustersIfReady(){syncClusters();}
    map.on('zoomend moveend',function(){setTimeout(syncClusters,350);});
    document.addEventListener('auctionfilter',update);
    if(HOME)document.addEventListener('homemapchange',update);
    window.auctionMap={map:map,cluster:cluster,markers:markers};
    update();
  }catch(err){
    fallback('The map could not be loaded. All auction houses are listed below.');
    console.error(err);
  }
})();
